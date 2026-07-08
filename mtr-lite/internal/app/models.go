package app

import "time"

type PingSummary struct {
	Target    string        `json:"target"`
	IP        string        `json:"ip"`
	Hostname  string        `json:"hostname,omitempty"`
	Whois     *WhoisInfo    `json:"whois,omitempty"`
	Sent      int           `json:"sent"`
	Received  int           `json:"received"`
	Loss      float64       `json:"loss"`
	MinRTTMs  int64         `json:"min_rtt_ms"`
	MaxRTTMs  int64         `json:"max_rtt_ms"`
	AvgRTTMs  float64       `json:"avg_rtt_ms"`
	JitterMs  float64       `json:"jitter_ms"`
	Results   []PingLine    `json:"results"`
	TotalTime time.Duration `json:"total_time"`
}

type WhoisInfo struct {
	ASN          string   `json:"asn,omitempty"`
	Organization string   `json:"organization,omitempty"`
	Country      string   `json:"country,omitempty"`
	Block        string   `json:"block,omitempty"`
	Blocks       []string `json:"blocks,omitempty"`
	Server       string   `json:"server,omitempty"`
	Raw          string   `json:"raw,omitempty"`
}

type WhoisSummary struct {
	Target string     `json:"target"`
	Whois  *WhoisInfo `json:"whois,omitempty"`
}

type PingLine struct {
	Seq      int    `json:"seq"`
	IP       string `json:"ip"`
	RTTMs    int64  `json:"rtt_ms"`
	Success  bool   `json:"success"`
	ErrorMsg string `json:"error_msg,omitempty"`
}

type TraceSummary struct {
	Target string      `json:"target"`
	IP     string      `json:"ip"`
	Hops   []TraceLine `json:"hops"`
}

type TraceLine struct {
	Number   int           `json:"number"`
	IP       string        `json:"ip,omitempty"`
	Hostname string        `json:"hostname,omitempty"`
	RTTs     []int64       `json:"rtt_ms,omitempty"`
	Success  bool          `json:"success"`
	Reached  bool          `json:"reached"`
	ErrorMsg string        `json:"error_msg,omitempty"`
	Whois    *WhoisInfo    `json:"whois,omitempty"`
	Duration time.Duration `json:"duration,omitempty"`
}

type MTRSummary struct {
	Target      string         `json:"target"`
	IP          string         `json:"ip"`
	Hops        []MTRHopStats  `json:"hops"`
	CurrentHops []MTRHopStats  `json:"current_hops,omitempty"`
	Routes      []MTRRouteInfo `json:"routes,omitempty"`
}

type MTRHopStats struct {
	Number     int         `json:"number"`
	IP         string      `json:"ip,omitempty"`
	Hostname   string      `json:"hostname,omitempty"`
	Sent       int         `json:"sent"`
	Received   int         `json:"received"`
	Loss       float64     `json:"loss"`
	LastRTTMs  int64       `json:"last_rtt_ms"`
	BestRTTMs  int64       `json:"best_rtt_ms"`
	WorstRTTMs int64       `json:"worst_rtt_ms"`
	AvgRTTMs   float64     `json:"avg_rtt_ms"`
	JitterMs   float64     `json:"jitter_ms"`
	RTTs       []int64     `json:"rtt_ms,omitempty"`
	Samples    []MTRSample `json:"samples,omitempty"`
	Whois      *WhoisInfo  `json:"whois,omitempty"`
	Active     bool        `json:"active"`
}

type MTRRouteInfo struct {
	ID         int           `json:"id"`
	FirstRound int           `json:"first_round"`
	LastRound  int           `json:"last_round"`
	Current    bool          `json:"current"`
	Hops       []MTRHopStats `json:"hops"`
}

type MTRProgress struct {
	Round     int    `json:"round"`
	Hop       int    `json:"hop"`
	MaxHops   int    `json:"max_hops"`
	Phase     string `json:"phase"`
	Message   string `json:"message,omitempty"`
	StartedAt string `json:"started_at,omitempty"`
}

type MTRSample struct {
	IP       string     `json:"ip,omitempty"`
	Hostname string     `json:"hostname,omitempty"`
	Whois    *WhoisInfo `json:"whois,omitempty"`
	Round    int        `json:"round"`
	Time     string     `json:"time,omitempty"`
	RTTMs    int64      `json:"rtt_ms"`
	Success  bool       `json:"success"`
	ErrorMsg string     `json:"error_msg,omitempty"`
}
