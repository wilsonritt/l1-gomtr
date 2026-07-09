package traceroute

import (
	"testing"

	"golang.org/x/net/icmp"
	"golang.org/x/net/ipv4"
	"golang.org/x/net/ipv6"
)

func TestEchoMatchesExpectedIDAndSequence(t *testing.T) {
	message := &icmp.Message{
		Type: ipv4.ICMPTypeEchoReply,
		Body: &icmp.Echo{ID: 1234, Seq: 203},
	}

	if !echoMatches(message, 1234, 203) {
		t.Fatal("expected echo reply to match")
	}
	if echoMatches(message, 1234, 202) {
		t.Fatal("expected stale echo reply to be ignored")
	}
}

func TestTimeExceededMatchesInnerIPv4Echo(t *testing.T) {
	message := parsedTimeExceeded(t, 1, ipv4.ICMPTypeTimeExceeded, innerIPv4Echo(t, 1234, 203))

	if !timeExceededMatches(message, 1, 1234, 203) {
		t.Fatal("expected time exceeded to match inner echo")
	}
	if timeExceededMatches(message, 1, 1234, 202) {
		t.Fatal("expected stale time exceeded to be ignored")
	}
}

func TestTimeExceededMatchesInnerIPv6Echo(t *testing.T) {
	message := parsedTimeExceeded(t, 58, ipv6.ICMPTypeTimeExceeded, innerIPv6Echo(t, 1234, 203))

	if !timeExceededMatches(message, 58, 1234, 203) {
		t.Fatal("expected time exceeded to match inner echo")
	}
	if timeExceededMatches(message, 58, 1234, 202) {
		t.Fatal("expected stale time exceeded to be ignored")
	}
}

func parsedTimeExceeded(t *testing.T, protocol int, messageType icmp.Type, inner []byte) *icmp.Message {
	t.Helper()

	bytes, err := (&icmp.Message{
		Type: messageType,
		Body: &icmp.TimeExceeded{Data: inner},
	}).Marshal(nil)
	if err != nil {
		t.Fatalf("marshal time exceeded: %v", err)
	}

	message, err := icmp.ParseMessage(protocol, bytes)
	if err != nil {
		t.Fatalf("parse time exceeded: %v", err)
	}

	return message
}

func innerIPv4Echo(t *testing.T, id int, seq int) []byte {
	t.Helper()

	echo := echoRequestBytes(t, ipv4.ICMPTypeEcho, id, seq)
	header, err := (&ipv4.Header{
		Version:  4,
		Len:      20,
		TotalLen: 20 + len(echo),
		TTL:      1,
		Protocol: 1,
		Src:      []byte{192, 0, 2, 10},
		Dst:      []byte{198, 51, 100, 10},
	}).Marshal()
	if err != nil {
		t.Fatalf("marshal ipv4 header: %v", err)
	}

	return append(header, echo...)
}

func innerIPv6Echo(t *testing.T, id int, seq int) []byte {
	t.Helper()

	echo := echoRequestBytes(t, ipv6.ICMPTypeEchoRequest, id, seq)
	header := []byte{
		0x60, 0, 0, 0,
		byte(len(echo) >> 8), byte(len(echo)),
		58,
		1,
		0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
		0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2,
	}

	return append(header, echo...)
}

func echoRequestBytes(t *testing.T, messageType icmp.Type, id int, seq int) []byte {
	t.Helper()

	bytes, err := (&icmp.Message{
		Type: messageType,
		Body: &icmp.Echo{ID: id, Seq: seq, Data: []byte("mtr-lite-trace")},
	}).Marshal(nil)
	if err != nil {
		t.Fatalf("marshal echo: %v", err)
	}

	return bytes
}
