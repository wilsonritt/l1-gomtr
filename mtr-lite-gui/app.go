package main

import (
	"context"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	mtrapp "mtr-lite/internal/app"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type App struct {
	ctx    context.Context
	mu     sync.Mutex
	cancel context.CancelFunc
	reset  chan struct{}
	runID  int
}

type Request struct {
	Target      string `json:"target"`
	Count       int    `json:"count"`
	Continuous  bool   `json:"continuous"`
	IntervalMs  int    `json:"intervalMs"`
	TimeoutMs   int    `json:"timeoutMs"`
	IPv4Only    bool   `json:"ipv4Only"`
	IPv6Only    bool   `json:"ipv6Only"`
	PTR         bool   `json:"ptr"`
	Whois       bool   `json:"whois"`
	WhoisServer string `json:"whoisServer"`
	MaxHops     int    `json:"maxHops"`
	Probes      int    `json:"probes"`
}

func NewApp() *App {
	return &App{}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

func (a *App) RunPing(req Request) (mtrapp.PingSummary, error) {
	if req.Count == 0 && !req.Continuous {
		req.Count = 4
	}

	opts := toOptions(req)
	ctx, finish := a.startRun()
	defer finish()
	opts.Cancel = ctx.Done()
	opts.OnStart = func(summary mtrapp.PingSummary) {
		runtime.EventsEmit(a.ctx, "ping:start", summary)
	}
	opts.OnResult = func(line mtrapp.PingLine) {
		runtime.EventsEmit(a.ctx, "ping:line", line)
	}

	summary, err := mtrapp.RunPing(opts)
	if err == nil {
		runtime.EventsEmit(a.ctx, "ping:summary", summary)
	}

	return summary, err
}

func (a *App) RunTrace(req Request) (mtrapp.TraceSummary, error) {
	opts := toOptions(req)
	ctx, finish := a.startRun()
	defer finish()
	opts.Cancel = ctx.Done()
	opts.OnTrace = func(line mtrapp.TraceLine) {
		runtime.EventsEmit(a.ctx, "trace:line", line)
	}

	summary, err := mtrapp.RunTrace(opts)
	if err == nil {
		runtime.EventsEmit(a.ctx, "trace:summary", summary)
	}

	return summary, err
}

func (a *App) RunMTR(req Request) (mtrapp.MTRSummary, error) {
	opts := toOptions(req)
	ctx, finish := a.startRun()
	defer finish()
	opts.Cancel = ctx.Done()
	opts.Reset = a.currentReset()
	opts.OnMTR = func(summary mtrapp.MTRSummary) {
		runtime.EventsEmit(a.ctx, "mtr:summary", summary)
	}
	opts.OnMTRProgress = func(progress mtrapp.MTRProgress) {
		runtime.EventsEmit(a.ctx, "mtr:progress", progress)
	}

	summary, err := mtrapp.RunMTR(opts)
	if err == nil {
		runtime.EventsEmit(a.ctx, "mtr:done", summary)
	}

	return summary, err
}

func (a *App) RunWhois(req Request) (mtrapp.WhoisSummary, error) {
	opts := toOptions(req)
	ctx, finish := a.startRun()
	defer finish()

	done := make(chan struct{})
	var summary mtrapp.WhoisSummary
	var err error
	go func() {
		defer close(done)
		summary, err = mtrapp.LookupWhois(opts)
	}()

	select {
	case <-ctx.Done():
		return mtrapp.WhoisSummary{}, fmt.Errorf("consulta cancelada")
	case <-done:
		return summary, err
	}
}

func (a *App) Stop() {
	a.mu.Lock()
	defer a.mu.Unlock()

	if a.cancel != nil {
		a.cancel()
	}
}

func (a *App) ResetResults() {
	a.mu.Lock()
	defer a.mu.Unlock()

	if a.reset == nil {
		return
	}

	select {
	case a.reset <- struct{}{}:
	default:
	}
}

func (a *App) ExportResult(format string, content string) (string, error) {
	format = strings.ToLower(strings.TrimSpace(format))
	if format != "txt" && format != "json" && format != "html" {
		return "", fmt.Errorf("formato invalido: %s", format)
	}

	path, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "Exportar resultado",
		DefaultFilename: "gomtr-l1-sistemas-resultado." + format,
		Filters: []runtime.FileFilter{
			{
				DisplayName: strings.ToUpper(format) + " (*." + format + ")",
				Pattern:     "*." + format,
			},
		},
	})
	if err != nil {
		return "", err
	}
	if path == "" {
		return "", nil
	}

	if !strings.HasSuffix(strings.ToLower(path), "."+format) {
		path += "." + format
	}

	if err := os.WriteFile(path, []byte(content), 0644); err != nil {
		return "", err
	}

	return path, nil
}

func (a *App) startRun() (context.Context, func()) {
	a.mu.Lock()
	if a.cancel != nil {
		a.cancel()
	}

	ctx, cancel := context.WithCancel(context.Background())
	reset := make(chan struct{}, 1)
	a.runID++
	runID := a.runID
	a.cancel = cancel
	a.reset = reset
	a.mu.Unlock()

	return ctx, func() {
		a.mu.Lock()
		if a.runID == runID {
			a.cancel = nil
			a.reset = nil
		}
		a.mu.Unlock()
	}
}

func (a *App) currentReset() <-chan struct{} {
	a.mu.Lock()
	defer a.mu.Unlock()

	return a.reset
}

func toOptions(req Request) mtrapp.Options {
	if req.Continuous {
		req.Count = 0
	}
	if req.IntervalMs <= 0 {
		req.IntervalMs = 1000
	}
	if req.TimeoutMs <= 0 {
		req.TimeoutMs = 1000
	}
	if req.TimeoutMs > req.IntervalMs {
		req.TimeoutMs = req.IntervalMs
	}
	if req.MaxHops <= 0 {
		req.MaxHops = 30
	}
	if req.Probes <= 0 {
		req.Probes = 3
	}

	return mtrapp.Options{
		Target:      req.Target,
		IPv4Only:    req.IPv4Only,
		IPv6Only:    req.IPv6Only,
		Count:       req.Count,
		MaxHops:     req.MaxHops,
		Probes:      req.Probes,
		Interval:    time.Duration(req.IntervalMs) * time.Millisecond,
		Timeout:     time.Duration(req.TimeoutMs) * time.Millisecond,
		PTR:         req.PTR,
		Whois:       req.Whois,
		WhoisServer: req.WhoisServer,
	}
}
