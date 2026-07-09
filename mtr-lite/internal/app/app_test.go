package app

import (
	"net"
	"testing"
	"time"

	"mtr-lite/internal/traceroute"
)

func TestMTRRouteTrackerMergesPartialAdjacentHopObservations(t *testing.T) {
	tracker := newMTRRouteTracker()

	tracker.addRound(routeTrace("", "172.19.0.149"), 1, nil)
	tracker.addRound(routeTrace("100.106.0.1", ""), 2, nil)
	tracker.addRound(routeTrace("100.106.0.1", "172.19.0.149"), 3, nil)

	routes := tracker.infos()
	if len(routes) != 1 {
		t.Fatalf("expected one merged route, got %d", len(routes))
	}

	route := routes[0]
	if route.FirstRound != 1 {
		t.Fatalf("expected first round 1, got %d", route.FirstRound)
	}
	if route.LastRound != 3 {
		t.Fatalf("expected last round 3, got %d", route.LastRound)
	}

	want := map[int]string{
		1: "192.168.246.254",
		2: "100.106.0.1",
		3: "172.19.0.149",
		4: "172.18.6.1",
		9: "177.104.180.30",
	}
	got := map[int]string{}
	for _, hop := range route.Hops {
		got[hop.Number] = hop.IP
	}
	for number, ip := range want {
		if got[number] != ip {
			t.Fatalf("expected hop %d to be %s, got %q", number, ip, got[number])
		}
	}
}

func routeTrace(hop2 string, hop3 string) []traceroute.Hop {
	return []traceroute.Hop{
		testHop(1, "192.168.246.254"),
		testHop(2, hop2),
		testHop(3, hop3),
		testHop(4, "172.18.6.1"),
		testHop(5, ""),
		testHop(6, ""),
		testHop(7, ""),
		testHop(8, ""),
		testHop(9, "177.104.180.30"),
	}
}

func testHop(number int, ip string) traceroute.Hop {
	hop := traceroute.Hop{
		Number: number,
		Probes: []traceroute.Probe{{
			Success: ip != "",
			RTT:     time.Millisecond,
		}},
		Success: ip != "",
	}
	if ip != "" {
		hop.Address = net.ParseIP(ip)
	}
	return hop
}
