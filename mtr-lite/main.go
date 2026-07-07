package main

import (
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"mtr-lite/internal/app"
)

func main() {
	count := flag.Int("c", 4, "quantidade de pacotes")
	ipv4Only := flag.Bool("4", false, "usar apenas IPv4")
	ipv6Only := flag.Bool("6", false, "usar apenas IPv6")
	ptr := flag.Bool("ptr", false, "resolver PTR/reverso")
	whois := flag.Bool("whois", false, "consultar WHOIS")
	whoisServer := flag.String("whois-server", "auto", "servidor WHOIS: auto, arin, ripe, apnic, lacnic, afrinic, registro.br ou host")
	trace := flag.Bool("trace", false, "rodar traceroute")
	mtr := flag.Bool("mtr", false, "rodar modo MTR")
	maxHops := flag.Int("max-hops", 30, "TTL/hop limit maximo")
	probes := flag.Int("probes", 3, "probes por hop no traceroute")
	intervalMs := flag.Int("interval-ms", 1000, "intervalo entre checagens em milissegundos")
	flag.Parse()

	if flag.NArg() < 1 {
		fmt.Println("Uso: mtr-lite [-4|-6] [-c quantidade] [-interval-ms ms] [-ptr] [-whois] [-trace|-mtr] <host-ou-ip>")
		os.Exit(1)
	}

	if *ipv4Only && *ipv6Only {
		fmt.Println("Use apenas uma opcao: -4 ou -6")
		os.Exit(1)
	}
	if *trace && *mtr {
		fmt.Println("Use apenas uma opcao: -trace ou -mtr")
		os.Exit(1)
	}
	if *intervalMs <= 0 {
		fmt.Println("O intervalo deve ser maior que zero")
		os.Exit(1)
	}

	opts := app.Options{
		Target:      flag.Arg(0),
		IPv4Only:    *ipv4Only,
		IPv6Only:    *ipv6Only,
		Count:       *count,
		MaxHops:     *maxHops,
		Probes:      *probes,
		Interval:    time.Duration(*intervalMs) * time.Millisecond,
		PTR:         *ptr,
		Whois:       *whois,
		WhoisServer: *whoisServer,
		OnStart:     printPingStart,
		OnResult:    printPingLine,
		OnTrace:     printTraceLine,
		OnMTR:       printMTRSummary,
	}

	if *trace {
		if _, err := app.RunTrace(opts); err != nil {
			fmt.Printf("Erro: %v\n", err)
			os.Exit(1)
		}
		return
	}

	if *mtr {
		if _, err := app.RunMTR(opts); err != nil {
			fmt.Printf("Erro: %v\n", err)
			os.Exit(1)
		}
		return
	}

	summary, err := app.RunPing(opts)
	if err != nil {
		fmt.Printf("Erro: %v\n", err)
		os.Exit(1)
	}

	printPingSummary(summary)
}

func printPingStart(summary app.PingSummary) {
	fmt.Printf("PING %s (%s)", summary.Target, summary.IP)
	if summary.Hostname != "" {
		fmt.Printf(" [%s]", summary.Hostname)
	}
	fmt.Println(":")
	printWhois(summary.Whois)
}

func printPingSummary(summary app.PingSummary) {
	fmt.Printf("\n--- estatisticas ---\n")
	fmt.Printf("enviados=%d recebidos=%d perda=%.1f%% tempo_total=%s\n",
		summary.Sent,
		summary.Received,
		summary.Loss,
		summary.TotalTime,
	)
	fmt.Printf("rtt_min=%dms rtt_max=%dms rtt_media=%.1fms jitter=%.1fms\n",
		summary.MinRTTMs,
		summary.MaxRTTMs,
		summary.AvgRTTMs,
		summary.JitterMs,
	)
}

func printPingLine(result app.PingLine) {
	if !result.Success {
		fmt.Printf("seq=%d falha: %s\n", result.Seq, result.ErrorMsg)
		return
	}

	fmt.Printf("seq=%d resposta de %s tempo=%dms\n", result.Seq, result.IP, result.RTTMs)
}

func printTraceLine(line app.TraceLine) {
	host := line.IP
	if host == "" {
		host = "*"
	}
	if line.Hostname != "" {
		host = fmt.Sprintf("%s (%s)", line.Hostname, line.IP)
	}

	rtts := make([]string, 0, len(line.RTTs))
	for _, rtt := range line.RTTs {
		rtts = append(rtts, fmt.Sprintf("%dms", rtt))
	}
	if len(rtts) == 0 {
		rtts = append(rtts, "*")
	}

	fmt.Printf("%2d  %-45s  %s\n", line.Number, host, strings.Join(rtts, "  "))
	printWhois(line.Whois)
}

func printMTRSummary(summary app.MTRSummary) {
	fmt.Print("\033[H\033[2J")
	fmt.Printf("MTR %s (%s)\n", summary.Target, summary.IP)
	fmt.Println("hop  host                                           sent recv loss    last  best  worst avg   jitter")

	for _, hop := range summary.Hops {
		host := hop.IP
		if host == "" {
			host = "*"
		}
		if hop.Hostname != "" {
			host = fmt.Sprintf("%s (%s)", hop.Hostname, hop.IP)
		}

		fmt.Printf("%3d  %-45s %4d %4d %5.1f%% %5d %5d %6d %5.1f %6.1f\n",
			hop.Number,
			host,
			hop.Sent,
			hop.Received,
			hop.Loss,
			hop.LastRTTMs,
			hop.BestRTTMs,
			hop.WorstRTTMs,
			hop.AvgRTTMs,
			hop.JitterMs,
		)
		printWhois(hop.Whois)
	}
}

func printWhois(info *app.WhoisInfo) {
	if info == nil {
		return
	}

	fmt.Printf("     whois: asn=%s org=%s country=%s block=%s server=%s\n",
		valueOrDash(info.ASN),
		valueOrDash(info.Organization),
		valueOrDash(info.Country),
		valueOrDash(info.Block),
		valueOrDash(info.Server),
	)
}

func valueOrDash(value string) string {
	if value == "" {
		return "-"
	}

	return value
}
