package ping

import (
	"fmt"
	"net"
	"os"
	"time"

	"golang.org/x/net/icmp"
	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
)

type Result struct {
	IP       net.IP
	Seq      int
	RTT      time.Duration
	Success  bool
	ErrorMsg string
}

func Once(ip net.IP, seq int, timeout time.Duration) Result {
	isIPv4 := ip.To4() != nil

	network := "ip6:ipv6-icmp"
	protocol := ipv6.ICMPTypeEchoRequest.Protocol()
	var messageType icmp.Type = ipv6.ICMPTypeEchoRequest

	if isIPv4 {
		network = "ip4:icmp"
		protocol = 1
		messageType = ipv4.ICMPTypeEcho
	}

	conn, err := icmp.ListenPacket(network, "")
	if err != nil {
		return Result{IP: ip, Seq: seq, Success: false, ErrorMsg: err.Error()}
	}
	defer conn.Close()

	message := icmp.Message{
		Type: messageType,
		Code: 0,
		Body: &icmp.Echo{
			ID:   os.Getpid() & 0xffff,
			Seq:  seq,
			Data: []byte("mtr-lite"),
		},
	}

	bytes, err := message.Marshal(nil)
	if err != nil {
		return Result{IP: ip, Seq: seq, Success: false, ErrorMsg: err.Error()}
	}

	dst := &net.IPAddr{IP: ip}
	start := time.Now()

	_, err = conn.WriteTo(bytes, dst)
	if err != nil {
		return Result{IP: ip, Seq: seq, Success: false, ErrorMsg: err.Error()}
	}

	if err := conn.SetReadDeadline(time.Now().Add(timeout)); err != nil {
		return Result{IP: ip, Seq: seq, Success: false, ErrorMsg: err.Error()}
	}

	reply := make([]byte, 1500)
	n, _, err := conn.ReadFrom(reply)
	if err != nil {
		return Result{IP: ip, Seq: seq, Success: false, ErrorMsg: err.Error()}
	}

	parsed, err := icmp.ParseMessage(protocol, reply[:n])
	if err != nil {
		return Result{IP: ip, Seq: seq, Success: false, ErrorMsg: err.Error()}
	}

	switch parsed.Type {
	case ipv4.ICMPTypeEchoReply, ipv6.ICMPTypeEchoReply:
		return Result{IP: ip, Seq: seq, RTT: time.Since(start), Success: true}
	default:
		return Result{IP: ip, Seq: seq, Success: false, ErrorMsg: fmt.Sprintf("resposta ICMP inesperada: %v", parsed.Type)}
	}
}
