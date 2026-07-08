//go:build windows

package traceroute

import (
	"encoding/binary"
	"fmt"
	"net"
	"sort"
	"sync"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

func runParallel(opts Options) ([]Hop, error) {
	if opts.Target.To4() != nil {
		return runIPv4Parallel(opts)
	}

	return runIPv6Parallel(opts)
}

func runIPv4Parallel(opts Options) ([]Hop, error) {
	ip4 := opts.Target.To4()
	if ip4 == nil {
		return nil, fmt.Errorf("target IPv4 invalido")
	}

	hops := make([]Hop, opts.MaxHops)
	var wg sync.WaitGroup

	for ttl := 1; ttl <= opts.MaxHops; ttl++ {
		if opts.OnHopStart != nil {
			opts.OnHopStart(ttl)
		}

		wg.Add(1)
		go func(ttl int) {
			defer wg.Done()

			handle, _, err := procIcmpCreateFile.Call()
			if handle == uintptr(windows.InvalidHandle) {
				hops[ttl-1] = Hop{
					Number:   ttl,
					Probes:   []Probe{{Success: false, ErrorMsg: err.Error()}},
					ErrorMsg: err.Error(),
				}
				return
			}
			defer procIcmpCloseHandle.Call(handle)

			hop := Hop{Number: ttl}
			for probe := 1; probe <= opts.Probes; probe++ {
				result, address, reached := sendWindowsICMPProbe(handle, ip4, ttl, opts.Timeout)
				hop.Probes = append(hop.Probes, result)

				if address != nil && hop.Address == nil {
					hop.Address = address
				}
				if result.Success {
					hop.Success = true
				}
				if reached {
					hop.Reached = true
				}
			}

			hops[ttl-1] = hop
			if opts.OnHop != nil {
				opts.OnHop(hop)
			}
		}(ttl)
	}

	wg.Wait()
	return finalizeParallelHops(hops, opts.Target), nil
}

func runIPv6Parallel(opts Options) ([]Hop, error) {
	ip16 := opts.Target.To16()
	if ip16 == nil || opts.Target.To4() != nil {
		return nil, fmt.Errorf("target IPv6 invalido")
	}

	var source windows.RawSockaddrInet6
	source.Family = windows.AF_INET6

	var destination windows.RawSockaddrInet6
	destination.Family = windows.AF_INET6
	copy(destination.Addr[:], ip16)

	hops := make([]Hop, opts.MaxHops)
	var wg sync.WaitGroup

	for ttl := 1; ttl <= opts.MaxHops; ttl++ {
		if opts.OnHopStart != nil {
			opts.OnHopStart(ttl)
		}

		wg.Add(1)
		go func(ttl int) {
			defer wg.Done()

			handle, _, err := procIcmp6CreateFile.Call()
			if handle == uintptr(windows.InvalidHandle) {
				hops[ttl-1] = Hop{
					Number:   ttl,
					Probes:   []Probe{{Success: false, ErrorMsg: err.Error()}},
					ErrorMsg: err.Error(),
				}
				return
			}
			defer procIcmpCloseHandle.Call(handle)

			hop := Hop{Number: ttl}
			for probe := 1; probe <= opts.Probes; probe++ {
				result, address, reached := sendWindowsICMPv6Probe(handle, &source, &destination, ttl, opts.Timeout)
				hop.Probes = append(hop.Probes, result)

				if address != nil && hop.Address == nil {
					hop.Address = address
				}
				if result.Success {
					hop.Success = true
				}
				if reached {
					hop.Reached = true
				}
			}

			hops[ttl-1] = hop
			if opts.OnHop != nil {
				opts.OnHop(hop)
			}
		}(ttl)
	}

	wg.Wait()
	return finalizeParallelHops(hops, opts.Target), nil
}

func finalizeParallelHops(hops []Hop, target net.IP) []Hop {
	sort.Slice(hops, func(i, j int) bool {
		return hops[i].Number < hops[j].Number
	})

	final := make([]Hop, 0, len(hops))
	for _, hop := range hops {
		if hop.Number == 0 {
			continue
		}
		if hop.Address != nil && target != nil && hop.Address.Equal(target) {
			hop.Reached = true
		}
		final = append(final, hop)
		if hop.Reached {
			break
		}
	}

	return final
}

const (
	ipSuccess           = 0
	ipReqTimedOut       = 11010
	ipTTLExpiredTransit = 11013
)

var (
	iphlpapi            = windows.NewLazySystemDLL("iphlpapi.dll")
	procIcmpCreateFile  = iphlpapi.NewProc("IcmpCreateFile")
	procIcmpCloseHandle = iphlpapi.NewProc("IcmpCloseHandle")
	procIcmpSendEcho    = iphlpapi.NewProc("IcmpSendEcho")
	procIcmp6CreateFile = iphlpapi.NewProc("Icmp6CreateFile")
	procIcmp6SendEcho2  = iphlpapi.NewProc("Icmp6SendEcho2")
)

type ipOptionInformation struct {
	TTL         byte
	TOS         byte
	Flags       byte
	OptionsSize byte
	OptionsData uintptr
}

type icmpEchoReply struct {
	Address       uint32
	Status        uint32
	RoundTripTime uint32
	DataSize      uint16
	Reserved      uint16
	Data          uintptr
	Options       ipOptionInformation
}

type icmpv6EchoReply struct {
	Address       windows.RawSockaddrInet6
	Status        uint32
	RoundTripTime uint32
}

func runIPv4Native(opts Options) ([]Hop, error) {
	handle, _, err := procIcmpCreateFile.Call()
	if handle == uintptr(windows.InvalidHandle) {
		return nil, err
	}
	defer procIcmpCloseHandle.Call(handle)

	ip4 := opts.Target.To4()
	if ip4 == nil {
		return nil, fmt.Errorf("target IPv4 invalido")
	}

	var hops []Hop
	for ttl := 1; ttl <= opts.MaxHops; ttl++ {
		if isCancelled(opts.Cancel) {
			break
		}
		if opts.OnHopStart != nil {
			opts.OnHopStart(ttl)
		}

		hop := Hop{Number: ttl}

		for probe := 1; probe <= opts.Probes; probe++ {
			if isCancelled(opts.Cancel) {
				break
			}

			result, address, reached := sendWindowsICMPProbe(handle, ip4, ttl, opts.Timeout)
			hop.Probes = append(hop.Probes, result)

			if address != nil && hop.Address == nil {
				hop.Address = address
			}
			if result.Success {
				hop.Success = true
			}
			if reached {
				hop.Reached = true
			}
		}

		hops = append(hops, hop)
		if opts.OnHop != nil {
			opts.OnHop(hop)
		}
		if hop.Reached {
			break
		}
	}

	return hops, nil
}

func sendWindowsICMPProbe(handle uintptr, target net.IP, ttl int, timeout time.Duration) (Probe, net.IP, bool) {
	data := []byte("mtr-lite-trace")
	options := ipOptionInformation{TTL: byte(ttl)}
	replyBuffer := make([]byte, int(unsafe.Sizeof(icmpEchoReply{}))+len(data)+8)
	timeoutMS := uint32(timeout / time.Millisecond)
	if timeoutMS == 0 {
		timeoutMS = 1
	}

	replyCount, _, callErr := procIcmpSendEcho.Call(
		handle,
		uintptr(binary.LittleEndian.Uint32(target)),
		uintptr(unsafe.Pointer(&data[0])),
		uintptr(uint16(len(data))),
		uintptr(unsafe.Pointer(&options)),
		uintptr(unsafe.Pointer(&replyBuffer[0])),
		uintptr(uint32(len(replyBuffer))),
		uintptr(timeoutMS),
	)
	if replyCount == 0 {
		if callErr != windows.ERROR_SUCCESS {
			return Probe{Success: false, ErrorMsg: callErr.Error()}, nil, false
		}
		return Probe{Success: false, ErrorMsg: "sem resposta"}, nil, false
	}

	reply := (*icmpEchoReply)(unsafe.Pointer(&replyBuffer[0]))
	address := ipFromWindowsAddress(reply.Address)

	switch reply.Status {
	case ipSuccess:
		return Probe{RTT: time.Duration(reply.RoundTripTime) * time.Millisecond, Success: true}, address, true
	case ipTTLExpiredTransit:
		return Probe{RTT: time.Duration(reply.RoundTripTime) * time.Millisecond, Success: true}, address, false
	case ipReqTimedOut:
		return Probe{Success: false, ErrorMsg: "timeout"}, nil, false
	default:
		return Probe{Success: false, ErrorMsg: fmt.Sprintf("status ICMP %d", reply.Status)}, address, false
	}
}

func ipFromWindowsAddress(address uint32) net.IP {
	ip := make(net.IP, net.IPv4len)
	binary.LittleEndian.PutUint32(ip, address)
	return ip
}

func runIPv6Native(opts Options) ([]Hop, error) {
	handle, _, err := procIcmp6CreateFile.Call()
	if handle == uintptr(windows.InvalidHandle) {
		return nil, err
	}
	defer procIcmpCloseHandle.Call(handle)

	ip16 := opts.Target.To16()
	if ip16 == nil || opts.Target.To4() != nil {
		return nil, fmt.Errorf("target IPv6 invalido")
	}

	var source windows.RawSockaddrInet6
	source.Family = windows.AF_INET6

	var destination windows.RawSockaddrInet6
	destination.Family = windows.AF_INET6
	copy(destination.Addr[:], ip16)

	var hops []Hop
	for ttl := 1; ttl <= opts.MaxHops; ttl++ {
		if isCancelled(opts.Cancel) {
			break
		}
		if opts.OnHopStart != nil {
			opts.OnHopStart(ttl)
		}

		hop := Hop{Number: ttl}
		for probe := 1; probe <= opts.Probes; probe++ {
			if isCancelled(opts.Cancel) {
				break
			}

			result, address, reached := sendWindowsICMPv6Probe(handle, &source, &destination, ttl, opts.Timeout)
			hop.Probes = append(hop.Probes, result)

			if address != nil && hop.Address == nil {
				hop.Address = address
			}
			if result.Success {
				hop.Success = true
			}
			if reached {
				hop.Reached = true
			}
		}

		hops = append(hops, hop)
		if opts.OnHop != nil {
			opts.OnHop(hop)
		}
		if hop.Reached {
			break
		}
	}

	return hops, nil
}

func sendWindowsICMPv6Probe(handle uintptr, source *windows.RawSockaddrInet6, destination *windows.RawSockaddrInet6, ttl int, timeout time.Duration) (Probe, net.IP, bool) {
	data := []byte("mtr-lite-trace")
	options := ipOptionInformation{TTL: byte(ttl)}
	replyBuffer := make([]byte, int(unsafe.Sizeof(icmpv6EchoReply{}))+len(data)+8)
	timeoutMS := uint32(timeout / time.Millisecond)
	if timeoutMS == 0 {
		timeoutMS = 1
	}

	replyCount, _, callErr := procIcmp6SendEcho2.Call(
		handle,
		0,
		0,
		0,
		uintptr(unsafe.Pointer(source)),
		uintptr(unsafe.Pointer(destination)),
		uintptr(unsafe.Pointer(&data[0])),
		uintptr(uint16(len(data))),
		uintptr(unsafe.Pointer(&options)),
		uintptr(unsafe.Pointer(&replyBuffer[0])),
		uintptr(uint32(len(replyBuffer))),
		uintptr(timeoutMS),
	)
	if replyCount == 0 {
		if callErr != windows.ERROR_SUCCESS {
			return Probe{Success: false, ErrorMsg: callErr.Error()}, nil, false
		}
		return Probe{Success: false, ErrorMsg: "sem resposta"}, nil, false
	}

	reply := (*icmpv6EchoReply)(unsafe.Pointer(&replyBuffer[0]))
	address := ipFromWindowsIPv6Reply(replyBuffer)

	switch reply.Status {
	case ipSuccess:
		return Probe{RTT: time.Duration(reply.RoundTripTime) * time.Millisecond, Success: true}, address, true
	case ipTTLExpiredTransit:
		return Probe{RTT: time.Duration(reply.RoundTripTime) * time.Millisecond, Success: true}, address, false
	case ipReqTimedOut:
		return Probe{Success: false, ErrorMsg: "timeout"}, nil, false
	default:
		return Probe{Success: false, ErrorMsg: fmt.Sprintf("status ICMP %d", reply.Status)}, address, false
	}
}

func ipFromWindowsIPv6Reply(replyBuffer []byte) net.IP {
	const ipv6AddressOffset = 6
	if len(replyBuffer) < ipv6AddressOffset+net.IPv6len {
		return nil
	}

	return net.IP(append([]byte(nil), replyBuffer[ipv6AddressOffset:ipv6AddressOffset+net.IPv6len]...))
}
