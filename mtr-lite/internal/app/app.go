package app

import (
	"fmt"
	"net"
	"sort"
	"strings"
	"sync"
	"time"

	"mtr-lite/internal/dns"
	"mtr-lite/internal/ping"
	"mtr-lite/internal/traceroute"
	"mtr-lite/internal/whois"
)

type Options struct {
	Target        string
	IPv4Only      bool
	IPv6Only      bool
	Count         int
	MaxHops       int
	Probes        int
	Interval      time.Duration
	Timeout       time.Duration
	PTR           bool
	Whois         bool
	WhoisServer   string
	Cancel        <-chan struct{}
	Reset         <-chan struct{}
	OnStart       func(PingSummary)
	OnResult      func(PingLine)
	OnTrace       func(TraceLine)
	OnMTR         func(MTRSummary)
	OnMTRProgress func(MTRProgress)
}

func RunPing(opts Options) (PingSummary, error) {
	interval := intervalOrDefault(opts.Interval)
	timeout := timeoutOrDefault(opts.Timeout)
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
		pingResult := ping.Once(ip, seq, timeout)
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
	timeout := timeoutOrDefault(opts.Timeout)

	hops, err := traceroute.Run(traceroute.Options{
		Target:  ip,
		MaxHops: opts.MaxHops,
		Probes:  opts.Probes,
		Timeout: timeout,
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
	timeout := timeoutOrDefault(opts.Timeout)
	ip, err := resolveOneIP(opts)
	if err != nil {
		return MTRSummary{}, err
	}

	rounds := opts.Count
	continuous := rounds <= 0
	stats := map[int]*mtrAccumulator{}
	routes := newMTRRouteTracker()
	activeHops := map[int]bool{}
	results := make(chan mtrRoundResult)
	maxInFlight := maxMTRInFlight(interval, timeout)
	nextRound := 1
	inFlight := 0
	resetFromRound := 0
	scheduling := true
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	startRound := func(roundNumber int) {
		inFlight++
		go func() {
			results <- runMTRRound(opts, ip, roundNumber, timeout)
		}()
	}

	if scheduling && (continuous || nextRound <= rounds) && !isCancelled(opts.Cancel) {
		startRound(nextRound)
		nextRound++
	}

	for scheduling || inFlight > 0 {
		if !scheduling && inFlight == 0 {
			break
		}

		select {
		case <-opts.Cancel:
			scheduling = false

		case <-opts.Reset:
			stats = map[int]*mtrAccumulator{}
			routes = newMTRRouteTracker()
			activeHops = map[int]bool{}
			resetFromRound = nextRound
			if opts.OnMTR != nil {
				opts.OnMTR(buildMTRSummary(opts.Target, ip.String(), stats, activeHops, routes.infos(), nil))
			}

		case <-ticker.C:
			if !scheduling {
				continue
			}
			if !continuous && nextRound > rounds {
				scheduling = false
				continue
			}
			if inFlight >= maxInFlight {
				continue
			}
			startRound(nextRound)
			nextRound++

		case result := <-results:
			inFlight--
			if result.err != nil {
				return MTRSummary{}, result.err
			}
			if resetFromRound > 0 && result.round < resetFromRound {
				continue
			}
			activeHops = result.activeHops
			for _, hop := range result.trace {
				acc := stats[hop.Number]
				if acc == nil {
					acc = &mtrAccumulator{number: hop.Number}
					stats[hop.Number] = acc
				}
				acc.setAddress(hop)
				acc.addHop(hop, result.round)
				acc.copyMatchingMetadataFrom(result.currentStats[hop.Number])

				globalChanged := acc.enrichHop(hop, opts.PTR, opts.Whois, opts.WhoisServer)
				liveAcc := result.currentStats[hop.Number]
				if liveAcc != nil {
					liveChanged := liveAcc.enrichHop(hop, opts.PTR, opts.Whois, opts.WhoisServer)
					if globalChanged || liveChanged {
						liveAcc.copyMatchingMetadataFrom(acc)
					}
				}
			}

			routes.addRound(result.trace, result.round, result.currentStats)

			if opts.OnMTR != nil {
				opts.OnMTR(buildMTRSummary(opts.Target, ip.String(), stats, activeHops, routes.infos(), nil))
			}
			if opts.OnMTRProgress != nil {
				opts.OnMTRProgress(MTRProgress{
					Round:     result.round,
					Hop:       0,
					MaxHops:   opts.MaxHops,
					Phase:     "round-done",
					Message:   fmt.Sprintf("rodada %d concluida", result.round),
					StartedAt: time.Now().Format(time.RFC3339Nano),
				})
			}
		}
	}

	return buildMTRSummary(opts.Target, ip.String(), stats, activeHops, routes.infos(), nil), nil
}

type mtrRoundResult struct {
	round        int
	trace        []traceroute.Hop
	currentStats map[int]*mtrAccumulator
	activeHops   map[int]bool
	err          error
}

func runMTRRound(opts Options, ip net.IP, roundNumber int, timeout time.Duration) mtrRoundResult {
	activeHops := map[int]bool{}
	currentStats := map[int]*mtrAccumulator{}
	reachedHop := 0
	var liveMu sync.Mutex
	trace, err := traceroute.Run(traceroute.Options{
		Target:   ip,
		MaxHops:  opts.MaxHops,
		Probes:   1,
		Timeout:  timeout,
		Parallel: true,
		OnHopStart: func(number int) {
			if opts.OnMTRProgress != nil {
				opts.OnMTRProgress(MTRProgress{
					Round:     roundNumber,
					Hop:       number,
					MaxHops:   opts.MaxHops,
					Phase:     "checking",
					Message:   fmt.Sprintf("checando hop %d", number),
					StartedAt: time.Now().Format(time.RFC3339Nano),
				})
			}
		},
		OnHop: func(hop traceroute.Hop) {
			hop = normalizeReachedHop(hop, ip)
			liveMu.Lock()
			if reachedHop > 0 && hop.Number > reachedHop {
				liveMu.Unlock()
				return
			}

			activeHops[hop.Number] = true
			liveAcc := currentStats[hop.Number]
			if liveAcc == nil {
				liveAcc = &mtrAccumulator{number: hop.Number}
				currentStats[hop.Number] = liveAcc
			}
			liveAcc.setAddress(hop)
			liveAcc.addHop(hop, roundNumber)
			if hop.Reached && (reachedHop == 0 || hop.Number < reachedHop) {
				reachedHop = hop.Number
				for number := range activeHops {
					if number > reachedHop {
						delete(activeHops, number)
						delete(currentStats, number)
					}
				}
			}
			liveSummary := buildLiveMTRSummary(opts.Target, ip.String(), currentStats, activeHops)
			liveMu.Unlock()

			if opts.OnMTR != nil {
				opts.OnMTR(liveSummary)
			}

			if opts.OnMTRProgress != nil {
				phase := "ok"
				message := fmt.Sprintf("hop %d respondeu", hop.Number)
				if !hop.Success {
					phase = "timeout"
					message = fmt.Sprintf("hop %d sem resposta", hop.Number)
				}
				opts.OnMTRProgress(MTRProgress{
					Round:     roundNumber,
					Hop:       hop.Number,
					MaxHops:   opts.MaxHops,
					Phase:     phase,
					Message:   message,
					StartedAt: time.Now().Format(time.RFC3339Nano),
				})
			}
		},
	})

	trace = trimTraceAtTarget(trace, ip)

	liveMu.Lock()
	defer liveMu.Unlock()
	if reachedHop > 0 {
		for number := range activeHops {
			if number > reachedHop {
				delete(activeHops, number)
				delete(currentStats, number)
			}
		}
	}

	return mtrRoundResult{
		round:        roundNumber,
		trace:        trace,
		currentStats: currentStats,
		activeHops:   activeHops,
		err:          err,
	}
}

func normalizeReachedHop(hop traceroute.Hop, target net.IP) traceroute.Hop {
	if hop.Address != nil && target != nil && hop.Address.Equal(target) {
		hop.Reached = true
	}

	return hop
}

func trimTraceAtTarget(trace []traceroute.Hop, target net.IP) []traceroute.Hop {
	if len(trace) == 0 || target == nil {
		return trace
	}

	for index, hop := range trace {
		if hop.Reached || (hop.Address != nil && hop.Address.Equal(target)) {
			trace[index].Reached = true
			return trace[:index+1]
		}
	}

	return trace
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

func timeoutOrDefault(timeout time.Duration) time.Duration {
	if timeout <= 0 {
		return 1 * time.Second
	}

	return timeout
}

func maxMTRInFlight(interval time.Duration, timeout time.Duration) int {
	if interval <= 0 {
		return 1
	}

	max := int(timeout/interval) + 2
	if max < 1 {
		return 1
	}
	if max > 8 {
		return 8
	}

	return max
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

func (acc *mtrAccumulator) addHop(hop traceroute.Hop, round int) {
	sampleIP := ""
	sampleHostname := ""
	var sampleWhois *WhoisInfo
	sampleTime := time.Now().Format(time.RFC3339Nano)
	if hop.Address != nil {
		sampleIP = hop.Address.String()
		if sampleIP == acc.ip {
			sampleHostname = acc.hostname
			sampleWhois = acc.whois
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
				Time:     sampleTime,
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
			Time:     sampleTime,
			RTTMs:    rttMs,
			Success:  true,
		})
	}
}

func (acc *mtrAccumulator) setAddress(hop traceroute.Hop) bool {
	if hop.Address == nil {
		return false
	}

	ip := hop.Address.String()
	if acc.ip != "" {
		return acc.ip == ip
	}

	acc.ip = ip
	return true
}

func (acc *mtrAccumulator) enrichHop(hop traceroute.Hop, resolvePTR bool, lookupWhoisInfo bool, whoisServer string) bool {
	if hop.Address == nil {
		return false
	}

	ip := hop.Address.String()
	changed := false
	if acc.ip == "" {
		acc.ip = ip
		changed = true
	}
	if ip != acc.ip {
		return changed
	}
	if resolvePTR && acc.hostname == "" {
		acc.hostname = dns.LookupPTR(hop.Address)
		changed = true
	}
	if lookupWhoisInfo && acc.whois == nil {
		acc.whois = lookupWhois(hop.Address, true, whoisServer)
		changed = true
	}

	return changed
}

func (acc *mtrAccumulator) copyMatchingMetadataFrom(source *mtrAccumulator) {
	if source == nil {
		return
	}
	if acc.ip == "" {
		acc.ip = source.ip
	}
	if acc.ip != source.ip {
		return
	}
	if acc.hostname == "" {
		acc.hostname = source.hostname
	}
	if acc.whois == nil {
		acc.whois = source.whois
	}
}

type mtrRouteTracker struct {
	nextID   int
	current  *mtrRouteAccumulator
	bySig    map[string]*mtrRouteAccumulator
	sequence []*mtrRouteAccumulator
}

type mtrRouteAccumulator struct {
	id         int
	signature  string
	firstRound int
	lastRound  int
	current    bool
	stats      map[int]*mtrAccumulator
}

func newMTRRouteTracker() *mtrRouteTracker {
	return &mtrRouteTracker{bySig: map[string]*mtrRouteAccumulator{}}
}

func (tracker *mtrRouteTracker) addRound(trace []traceroute.Hop, round int, currentStats map[int]*mtrAccumulator) {
	signature, partial := mtrRouteSignature(trace)
	if signature == "" {
		return
	}
	if partial && tracker.current != nil && routeSignatureSubset(signature, tracker.current.signature) {
		signature = tracker.current.signature
	}

	route := tracker.bySig[signature]
	if route == nil {
		for _, existing := range tracker.sequence {
			if routeSignatureSubset(existing.signature, signature) {
				route = existing
				delete(tracker.bySig, existing.signature)
				existing.signature = signature
				tracker.bySig[signature] = existing
				break
			}
		}
		if route == nil {
			tracker.nextID++
			route = &mtrRouteAccumulator{
				id:         tracker.nextID,
				signature:  signature,
				firstRound: round,
				stats:      map[int]*mtrAccumulator{},
			}
			tracker.bySig[signature] = route
			tracker.sequence = append(tracker.sequence, route)
		}
	}
	tracker.mergeSubsetRoutes(route)

	if tracker.current != nil {
		tracker.current.current = false
	}
	tracker.current = route
	route.current = true
	route.lastRound = round

	for _, hop := range canonicalTraceForRoute(route, trace) {
		acc := route.stats[hop.Number]
		if acc == nil {
			acc = &mtrAccumulator{number: hop.Number}
			route.stats[hop.Number] = acc
		}
		acc.addHop(hop, round)
		acc.setAddress(hop)
		acc.copyMatchingMetadataFrom(currentStats[hop.Number])
	}
}

func (tracker *mtrRouteTracker) mergeSubsetRoutes(route *mtrRouteAccumulator) {
	if tracker == nil || route == nil {
		return
	}

	sequence := tracker.sequence[:0]
	for _, existing := range tracker.sequence {
		if existing == route {
			sequence = append(sequence, existing)
			continue
		}
		if !routeSignatureSubset(existing.signature, route.signature) {
			sequence = append(sequence, existing)
			continue
		}

		route.merge(existing)
		delete(tracker.bySig, existing.signature)
		if tracker.current == existing {
			tracker.current = route
		}
	}
	tracker.sequence = sequence
	tracker.bySig[route.signature] = route
}

func (route *mtrRouteAccumulator) merge(source *mtrRouteAccumulator) {
	if route == nil || source == nil {
		return
	}
	if route.firstRound == 0 || (source.firstRound > 0 && source.firstRound < route.firstRound) {
		route.firstRound = source.firstRound
	}
	if source.lastRound > route.lastRound {
		route.lastRound = source.lastRound
	}
	route.current = route.current || source.current

	for number, sourceAcc := range source.stats {
		acc := route.stats[number]
		if acc == nil {
			route.stats[number] = sourceAcc
			continue
		}
		acc.merge(sourceAcc)
	}
}

func (acc *mtrAccumulator) merge(source *mtrAccumulator) {
	if acc == nil || source == nil {
		return
	}
	if acc.ip == "" {
		acc.ip = source.ip
	}
	if acc.hostname == "" {
		acc.hostname = source.hostname
	}
	if acc.whois == nil {
		acc.whois = source.whois
	}
	acc.sent += source.sent
	acc.received += source.received
	acc.rtts = append(acc.rtts, source.rtts...)
	acc.samples = append(acc.samples, source.samples...)
}

func canonicalTraceForRoute(route *mtrRouteAccumulator, trace []traceroute.Hop) []traceroute.Hop {
	if route == nil || len(route.stats) == 0 {
		return trace
	}

	canonicalByIP := map[string]int{}
	for number, acc := range route.stats {
		if acc.ip != "" {
			canonicalByIP[acc.ip] = number
		}
	}
	if len(canonicalByIP) == 0 {
		return trace
	}

	occupied := map[int]bool{}
	normalized := make([]traceroute.Hop, 0, len(trace))
	for _, hop := range trace {
		if hop.Address == nil {
			continue
		}
		if canonicalNumber, ok := canonicalByIP[hop.Address.String()]; ok {
			hop.Number = canonicalNumber
		}
		occupied[hop.Number] = true
		normalized = append(normalized, hop)
	}

	for _, hop := range trace {
		if hop.Address != nil || occupied[hop.Number] {
			continue
		}
		occupied[hop.Number] = true
		normalized = append(normalized, hop)
	}

	sort.Slice(normalized, func(i, j int) bool {
		return normalized[i].Number < normalized[j].Number
	})

	return normalized
}

func (tracker *mtrRouteTracker) infos() []MTRRouteInfo {
	if tracker == nil || len(tracker.sequence) == 0 {
		return nil
	}

	infos := make([]MTRRouteInfo, 0, len(tracker.sequence))
	for _, route := range tracker.sequence {
		infos = append(infos, MTRRouteInfo{
			ID:         route.id,
			FirstRound: route.firstRound,
			LastRound:  route.lastRound,
			Current:    route.current,
			Hops:       buildMTRHops(route.stats, nil),
		})
	}

	return infos
}

func mtrRouteSignature(trace []traceroute.Hop) (string, bool) {
	parts := make([]string, 0, len(trace))
	partial := false
	for _, hop := range trace {
		if hop.Address == nil {
			partial = true
			continue
		}
		parts = append(parts, hop.Address.String())
	}

	return strings.Join(parts, "|"), partial
}

func routeSignatureSubset(candidate string, full string) bool {
	if candidate == "" || full == "" {
		return false
	}

	fullParts := map[string]bool{}
	for _, part := range strings.Split(full, "|") {
		fullParts[part] = true
	}
	for _, part := range strings.Split(candidate, "|") {
		if !fullParts[part] {
			return false
		}
	}

	return true
}

func buildMTRSummary(target string, ip string, stats map[int]*mtrAccumulator, activeHops map[int]bool, routes []MTRRouteInfo, currentHops []MTRHopStats) MTRSummary {
	hops := buildMTRHops(stats, activeHops)

	return MTRSummary{
		Target:      target,
		IP:          ip,
		Hops:        hops,
		CurrentHops: currentHops,
		Routes:      routes,
	}
}

func buildLiveMTRSummary(target string, ip string, stats map[int]*mtrAccumulator, activeHops map[int]bool) MTRSummary {
	return MTRSummary{
		Target:      target,
		IP:          ip,
		CurrentHops: buildActiveMTRHops(stats, activeHops),
	}
}

func buildMTRHops(stats map[int]*mtrAccumulator, activeHops map[int]bool) []MTRHopStats {
	hops := make([]MTRHopStats, 0, len(stats))

	for number := 1; ; number++ {
		acc := stats[number]
		if acc == nil {
			break
		}

		hops = append(hops, buildMTRHopStats(acc, activeHops))
	}

	return hops
}

func buildActiveMTRHops(stats map[int]*mtrAccumulator, activeHops map[int]bool) []MTRHopStats {
	if len(activeHops) == 0 {
		return nil
	}

	maxHop := 0
	for number := range activeHops {
		if number > maxHop {
			maxHop = number
		}
	}

	hops := make([]MTRHopStats, 0, len(activeHops))
	for number := 1; number <= maxHop; number++ {
		if !activeHops[number] {
			continue
		}
		if acc := stats[number]; acc != nil {
			hops = append(hops, buildMTRHopStats(acc, activeHops))
		}
	}

	return hops
}

func buildMTRHopStats(acc *mtrAccumulator, activeHops map[int]bool) MTRHopStats {
	minRTT, maxRTT, avgRTT, jitter := calculateRTTStats(acc.rtts)
	loss := 0.0
	if acc.sent > 0 {
		loss = float64(acc.sent-acc.received) / float64(acc.sent) * 100
	}

	lastRTT := int64(0)
	if len(acc.rtts) > 0 {
		lastRTT = acc.rtts[len(acc.rtts)-1]
	}

	return MTRHopStats{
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
		Active:     activeHops == nil || activeHops[acc.number],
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
