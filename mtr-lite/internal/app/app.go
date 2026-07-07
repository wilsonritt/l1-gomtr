package app

import (
	"fmt"
	"net"
	"time"

	"mtr-lite/internal/dns"
	"mtr-lite/internal/ping"
	"mtr-lite/internal/traceroute"
	"mtr-lite/internal/whois"
)

type Options struct {
	Target      string
	IPv4Only    bool
	IPv6Only    bool
	Count       int
	MaxHops     int
	Probes      int
	Interval    time.Duration
	PTR         bool
	Whois       bool
	WhoisServer string
	Cancel      <-chan struct{}
	OnStart     func(PingSummary)
	OnResult    func(PingLine)
	OnTrace     func(TraceLine)
	OnMTR       func(MTRSummary)
}

func RunPing(opts Options) (PingSummary, error) {
	interval := intervalOrDefault(opts.Interval)
	result, err := dns.Resolve(opts.Target)
	if err != nil {
		return PingSummary{}, fmt.Errorf("erro ao resolver %s: %w", opts.Target, err)
	}

	selectedIPs := filterIPs(result.IPs, opts.IPv4Only, opts.IPv6Only)
	if len(selectedIPs) == 0 {
		return PingSummary{}, fmt.Errorf("nenhum IP encontrado para o filtro informado")
	}

	ip := selectedIPs[0]
	hostname := ""
	if opts.PTR {
		hostname = dns.LookupPTR(ip)
	}

	whoisInfo := lookupWhois(ip, opts.Whois, opts.WhoisServer)
	start := time.Now()
	if opts.OnStart != nil {
		opts.OnStart(PingSummary{
			Target:   opts.Target,
			IP:       ip.String(),
			Hostname: hostname,
			Whois:    whoisInfo,
		})
	}

	sent := 0
	received := 0
	resultsCapacity := opts.Count
	if resultsCapacity < 0 {
		resultsCapacity = 0
	}
	lines := make([]PingLine, 0, resultsCapacity)
	rtts := make([]int64, 0, resultsCapacity)
	continuous := opts.Count <= 0

	for seq := 1; continuous || seq <= opts.Count; seq++ {
		if isCancelled(opts.Cancel) {
			break
		}

		sent++
		pingResult := ping.Once(ip, seq, 2*time.Second)
		var line PingLine

		if !pingResult.Success {
			line = PingLine{
				Seq:      seq,
				IP:       pingResult.IP.String(),
				Success:  false,
				ErrorMsg: pingResult.ErrorMsg,
			}
		} else {
			received++
			rttMs := pingResult.RTT.Milliseconds()
			line = PingLine{
				Seq:     pingResult.Seq,
				IP:      pingResult.IP.String(),
				RTTMs:   rttMs,
				Success: true,
			}
			rtts = append(rtts, rttMs)
		}

		lines = append(lines, line)
		if opts.OnResult != nil {
			opts.OnResult(line)
		}

		if continuous || seq < opts.Count {
			if sleepCancelled(interval, opts.Cancel) {
				break
			}
		}
	}

	loss := 0.0
	if sent > 0 {
		loss = float64(sent-received) / float64(sent) * 100
	}
	minRTT, maxRTT, avgRTT, jitter := calculateRTTStats(rtts)

	return PingSummary{
		Target:    opts.Target,
		IP:        ip.String(),
		Hostname:  hostname,
		Whois:     whoisInfo,
		Sent:      sent,
		Received:  received,
		Loss:      loss,
		MinRTTMs:  minRTT,
		MaxRTTMs:  maxRTT,
		AvgRTTMs:  avgRTT,
		JitterMs:  jitter,
		Results:   lines,
		TotalTime: time.Since(start),
	}, nil
}

func RunTrace(opts Options) (TraceSummary, error) {
	ip, err := resolveOneIP(opts)
	if err != nil {
		return TraceSummary{}, err
	}

	hops, err := traceroute.Run(traceroute.Options{
		Target:  ip,
		MaxHops: opts.MaxHops,
		Probes:  opts.Probes,
		Timeout: 2 * time.Second,
		Cancel:  opts.Cancel,
	})
	if err != nil {
		return TraceSummary{}, err
	}

	lines := make([]TraceLine, 0, len(hops))
	for _, hop := range hops {
		line := buildTraceLine(hop, opts.PTR, opts.Whois, opts.WhoisServer)
		lines = append(lines, line)
		if opts.OnTrace != nil {
			opts.OnTrace(line)
		}
	}

	return TraceSummary{
		Target: opts.Target,
		IP:     ip.String(),
		Hops:   lines,
	}, nil
}

func RunMTR(opts Options) (MTRSummary, error) {
	interval := intervalOrDefault(opts.Interval)
	ip, err := resolveOneIP(opts)
	if err != nil {
		return MTRSummary{}, err
	}

	rounds := opts.Count
	continuous := rounds <= 0
	stats := map[int]*mtrAccumulator{}

	for round := 0; continuous || round < rounds; round++ {
		if isCancelled(opts.Cancel) {
			break
		}

		trace, err := traceroute.Run(traceroute.Options{
			Target:  ip,
			MaxHops: opts.MaxHops,
			Probes:  1,
			Timeout: interval,
			Cancel:  opts.Cancel,
		})
		if err != nil {
			return MTRSummary{}, err
		}

		for _, hop := range trace {
			if isCancelled(opts.Cancel) {
				break
			}

			acc := stats[hop.Number]
			if acc == nil {
				acc = &mtrAccumulator{number: hop.Number}
				stats[hop.Number] = acc
			}
			acc.addHop(hop, round+1, opts.PTR, opts.Whois, opts.WhoisServer)

			if opts.OnMTR != nil {
				opts.OnMTR(buildMTRSummary(opts.Target, ip.String(), stats))
			}
		}

		if continuous || round+1 < rounds {
			if sleepCancelled(interval, opts.Cancel) {
				break
			}
		}
	}

	return buildMTRSummary(opts.Target, ip.String(), stats), nil
}

func LookupWhois(opts Options) (WhoisSummary, error) {
	info, err := whois.LookupValue(opts.Target, opts.WhoisServer, 5*time.Second)
	if err != nil {
		return WhoisSummary{}, err
	}

	return WhoisSummary{
		Target: opts.Target,
		Whois:  toWhoisInfo(info, true),
	}, nil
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

func sleepCancelled(duration time.Duration, cancel <-chan struct{}) bool {
	if cancel == nil {
		time.Sleep(duration)
		return false
	}

	timer := time.NewTimer(duration)
	defer timer.Stop()

	select {
	case <-cancel:
		return true
	case <-timer.C:
		return false
	}
}

func intervalOrDefault(interval time.Duration) time.Duration {
	if interval <= 0 {
		return 1 * time.Second
	}

	return interval
}

func calculateRTTStats(rtts []int64) (int64, int64, float64, float64) {
	if len(rtts) == 0 {
		return 0, 0, 0, 0
	}

	minRTT := rtts[0]
	maxRTT := rtts[0]
	totalRTT := int64(0)
	totalJitter := int64(0)

	for i, rtt := range rtts {
		if rtt < minRTT {
			minRTT = rtt
		}
		if rtt > maxRTT {
			maxRTT = rtt
		}

		totalRTT += rtt

		if i > 0 {
			totalJitter += absInt64(rtt - rtts[i-1])
		}
	}

	avgRTT := float64(totalRTT) / float64(len(rtts))
	jitter := 0.0
	if len(rtts) > 1 {
		jitter = float64(totalJitter) / float64(len(rtts)-1)
	}

	return minRTT, maxRTT, avgRTT, jitter
}

func absInt64(value int64) int64 {
	if value < 0 {
		return -value
	}

	return value
}

func resolveOneIP(opts Options) (net.IP, error) {
	result, err := dns.Resolve(opts.Target)
	if err != nil {
		return nil, fmt.Errorf("erro ao resolver %s: %w", opts.Target, err)
	}

	selectedIPs := filterIPs(result.IPs, opts.IPv4Only, opts.IPv6Only)
	if len(selectedIPs) == 0 {
		return nil, fmt.Errorf("nenhum IP encontrado para o filtro informado")
	}

	return selectedIPs[0], nil
}

func buildTraceLine(hop traceroute.Hop, resolvePTR bool, lookupWhoisInfo bool, whoisServer string) TraceLine {
	line := TraceLine{
		Number:  hop.Number,
		Success: hop.Success,
		Reached: hop.Reached,
	}

	if hop.Address != nil {
		line.IP = hop.Address.String()
		if resolvePTR {
			line.Hostname = dns.LookupPTR(hop.Address)
		}
		line.Whois = lookupWhois(hop.Address, lookupWhoisInfo, whoisServer)
	}

	for _, probe := range hop.Probes {
		if probe.Success {
			line.RTTs = append(line.RTTs, probe.RTT.Milliseconds())
			line.Duration += probe.RTT
		} else if line.ErrorMsg == "" {
			line.ErrorMsg = probe.ErrorMsg
		}
	}

	if len(line.RTTs) == 0 && line.ErrorMsg == "" {
		line.ErrorMsg = "sem resposta"
	}

	return line
}

func lookupWhois(ip net.IP, enabled bool, server string) *WhoisInfo {
	if !enabled || ip == nil {
		return nil
	}

	info, err := whois.LookupIPWithServer(ip, server, 5*time.Second)
	if err != nil {
		return &WhoisInfo{Organization: err.Error()}
	}

	return toWhoisInfo(info, false)
}

func toWhoisInfo(info whois.Info, includeRaw bool) *WhoisInfo {
	result := &WhoisInfo{
		ASN:          info.ASN,
		Organization: info.Organization,
		Country:      info.Country,
		Block:        info.Block,
		Blocks:       append([]string(nil), info.Blocks...),
		Server:       info.Server,
	}
	if includeRaw {
		result.Raw = info.Raw
	}

	return result
}

type mtrAccumulator struct {
	number   int
	ip       string
	hostname string
	whois    *WhoisInfo
	sent     int
	received int
	rtts     []int64
	samples  []MTRSample
}

func (acc *mtrAccumulator) addHop(hop traceroute.Hop, round int, resolvePTR bool, lookupWhoisInfo bool, whoisServer string) {
	sampleIP := ""
	sampleHostname := ""
	var sampleWhois *WhoisInfo
	if hop.Address != nil && acc.ip == "" {
		acc.ip = hop.Address.String()
		if resolvePTR {
			acc.hostname = dns.LookupPTR(hop.Address)
		}
		acc.whois = lookupWhois(hop.Address, lookupWhoisInfo, whoisServer)
	}
	if hop.Address != nil {
		sampleIP = hop.Address.String()
		if resolvePTR {
			if sampleIP == acc.ip {
				sampleHostname = acc.hostname
			} else {
				sampleHostname = dns.LookupPTR(hop.Address)
			}
		}
		if lookupWhoisInfo {
			if sampleIP == acc.ip {
				sampleWhois = acc.whois
			} else {
				sampleWhois = lookupWhois(hop.Address, true, whoisServer)
			}
		}
	}

	for _, probe := range hop.Probes {
		acc.sent++
		if !probe.Success {
			acc.samples = append(acc.samples, MTRSample{
				IP:       sampleIP,
				Hostname: sampleHostname,
				Whois:    sampleWhois,
				Round:    round,
				Success:  false,
				ErrorMsg: probe.ErrorMsg,
			})
			continue
		}

		acc.received++
		rttMs := probe.RTT.Milliseconds()
		acc.rtts = append(acc.rtts, rttMs)
		acc.samples = append(acc.samples, MTRSample{
			IP:       sampleIP,
			Hostname: sampleHostname,
			Whois:    sampleWhois,
			Round:    round,
			RTTMs:    rttMs,
			Success:  true,
		})
	}
}

func buildMTRSummary(target string, ip string, stats map[int]*mtrAccumulator) MTRSummary {
	hops := make([]MTRHopStats, 0, len(stats))

	for number := 1; ; number++ {
		acc := stats[number]
		if acc == nil {
			break
		}

		minRTT, maxRTT, avgRTT, jitter := calculateRTTStats(acc.rtts)
		loss := 0.0
		if acc.sent > 0 {
			loss = float64(acc.sent-acc.received) / float64(acc.sent) * 100
		}

		lastRTT := int64(0)
		if len(acc.rtts) > 0 {
			lastRTT = acc.rtts[len(acc.rtts)-1]
		}

		hops = append(hops, MTRHopStats{
			Number:     acc.number,
			IP:         acc.ip,
			Hostname:   acc.hostname,
			Sent:       acc.sent,
			Received:   acc.received,
			Loss:       loss,
			LastRTTMs:  lastRTT,
			BestRTTMs:  minRTT,
			WorstRTTMs: maxRTT,
			AvgRTTMs:   avgRTT,
			JitterMs:   jitter,
			RTTs:       append([]int64(nil), acc.rtts...),
			Samples:    append([]MTRSample(nil), acc.samples...),
			Whois:      acc.whois,
		})
	}

	return MTRSummary{
		Target: target,
		IP:     ip,
		Hops:   hops,
	}
}

func filterIPs(ips []net.IP, ipv4Only bool, ipv6Only bool) []net.IP {
	var filtered []net.IP

	for _, ip := range ips {
		isIPv4 := ip.To4() != nil

		if ipv4Only && !isIPv4 {
			continue
		}

		if ipv6Only && isIPv4 {
			continue
		}

		filtered = append(filtered, ip)
	}

	return filtered
}
