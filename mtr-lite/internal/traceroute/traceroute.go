package traceroute

import (
	"fmt"
	"net"
	"os"
	"time"

	"golang.org/x/net/icmp"
	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
)

type Probe struct {
	RTT      time.Duration
	Success  bool
	ErrorMsg string
}

type Hop struct {
	Number   int
	Address  net.IP
	Hostname string
	Probes   []Probe
	Reached  bool
	Success  bool
	ErrorMsg string
}

type Options struct {
	Target     net.IP
	MaxHops    int
	Probes     int
	Timeout    time.Duration
	Cancel     <-chan struct{}
	Parallel   bool
	OnHop      func(Hop)
	OnHopStart func(number int)
}

func Run(opts Options) ([]Hop, error) {
	if opts.Target == nil {
		return nil, fmt.Errorf("target vazio")
	}
	if opts.MaxHops <= 0 {
		opts.MaxHops = 30
	}
	if opts.Probes <= 0 {
		opts.Probes = 3
	}
	if opts.Timeout <= 0 {
		opts.Timeout = 2 * time.Second
	}
	if opts.Parallel {
		return runParallel(opts)
	}

	if opts.Target.To4() != nil {
		return runIPv4Native(opts)
	}

	return runIPv6Native(opts)
}

func runIPv4Raw(opts Options) ([]Hop, error) {
	conn, err := icmp.ListenPacket("ip4:icmp", "")
	if err != nil {
		return nil, err
	}
	defer conn.Close()

	var hops []Hop
	dst := &net.IPAddr{IP: opts.Target}

	for ttl := 1; ttl <= opts.MaxHops; ttl++ {
		if isCancelled(opts.Cancel) {
			break
		}
		if opts.OnHopStart != nil {
			opts.OnHopStart(ttl)
		}

		if err := conn.IPv4PacketConn().SetTTL(ttl); err != nil {
			return nil, err
		}

		hop := Hop{Number: ttl}
		for probe := 1; probe <= opts.Probes; probe++ {
			if isCancelled(opts.Cancel) {
				break
			}

			seq := ttl*100 + probe
			result, address, reached := sendProbe(conn, dst, ipv4.ICMPTypeEcho, 1, seq, opts.Timeout)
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

func runIPv6Raw(opts Options) ([]Hop, error) {
	conn, err := icmp.ListenPacket("ip6:ipv6-icmp", "")
	if err != nil {
		return nil, err
	}
	defer conn.Close()

	var hops []Hop
	dst := &net.IPAddr{IP: opts.Target}

	for ttl := 1; ttl <= opts.MaxHops; ttl++ {
		if isCancelled(opts.Cancel) {
			break
		}
		if opts.OnHopStart != nil {
			opts.OnHopStart(ttl)
		}

		if err := conn.IPv6PacketConn().SetHopLimit(ttl); err != nil {
			return nil, err
		}

		hop := Hop{Number: ttl}
		for probe := 1; probe <= opts.Probes; probe++ {
			if isCancelled(opts.Cancel) {
				break
			}

			seq := ttl*100 + probe
			result, address, reached := sendProbe(conn, dst, ipv6.ICMPTypeEchoRequest, 58, seq, opts.Timeout)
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

func sendProbe(conn *icmp.PacketConn, dst net.Addr, messageType icmp.Type, protocol int, seq int, timeout time.Duration) (Probe, net.IP, bool) {
	message := icmp.Message{
		Type: messageType,
		Code: 0,
		Body: &icmp.Echo{
			ID:   os.Getpid() & 0xffff,
			Seq:  seq,
			Data: []byte("mtr-lite-trace"),
		},
	}

	bytes, err := message.Marshal(nil)
	if err != nil {
		return Probe{Success: false, ErrorMsg: err.Error()}, nil, false
	}

	start := time.Now()
	if _, err := conn.WriteTo(bytes, dst); err != nil {
		return Probe{Success: false, ErrorMsg: err.Error()}, nil, false
	}

	if err := conn.SetReadDeadline(time.Now().Add(timeout)); err != nil {
		return Probe{Success: false, ErrorMsg: err.Error()}, nil, false
	}

	reply := make([]byte, 1500)
	n, peer, err := conn.ReadFrom(reply)
	if err != nil {
		return Probe{Success: false, ErrorMsg: err.Error()}, nil, false
	}

	parsed, err := icmp.ParseMessage(protocol, reply[:n])
	if err != nil {
		return Probe{Success: false, ErrorMsg: err.Error()}, peerIP(peer), false
	}

	switch parsed.Type {
	case ipv4.ICMPTypeTimeExceeded, ipv6.ICMPTypeTimeExceeded:
		return Probe{RTT: time.Since(start), Success: true}, peerIP(peer), false
	case ipv4.ICMPTypeEchoReply, ipv6.ICMPTypeEchoReply:
		return Probe{RTT: time.Since(start), Success: true}, peerIP(peer), true
	default:
		return Probe{Success: false, ErrorMsg: fmt.Sprintf("resposta ICMP inesperada: %v", parsed.Type)}, peerIP(peer), false
	}
}

func peerIP(addr net.Addr) net.IP {
	if ipAddr, ok := addr.(*net.IPAddr); ok {
		return ipAddr.IP
	}

	return nil
}

func isCancelled(cancel <-chan struct{}) bool {
	if cancel == nil {
		return false
	}

	select {
	case <-cancel:
		return true
	default:
		return false
	}
}
