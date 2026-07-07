# Laboratório Go: MTR Lite para Windows/Linux

Este roteiro é para criar um projeto simples em Go, começando por uma CLI de diagnóstico de rede e evoluindo passo a passo. A ideia é aprender o básico da linguagem enquanto constrói uma ferramenta real.

Objetivo inicial:

- Resolver domínio para IPv4/IPv6.
- Executar ping simples.
- Preparar estrutura para traceroute.
- Preparar integração futura com WHOIS.
- Preparar base para interface gráfica no futuro com Wails + React.

> Nome sugerido do projeto: `mtr-lite`

---

## 0. Pré-requisitos

Instale o Go:

```bash
# Linux
sudo apt update
sudo apt install golang-go
```

No Windows, baixe em:

```text
https://go.dev/dl/
```

Valide a instalação:

```bash
go version
```

Você deve ver algo parecido com:

```text
go version go1.22.x windows/amd64
```

ou:

```text
go version go1.22.x linux/amd64
```

---

## 1. Criar o projeto

Crie a pasta do projeto:

```bash
mkdir mtr-lite
cd mtr-lite
```

Inicialize o módulo Go:

```bash
go mod init mtr-lite
```

Estrutura inicial:

```text
mtr-lite/
  go.mod
```

---

## 2. Primeiro programa em Go

Crie o arquivo `main.go`:

```go
package main

import "fmt"

func main() {
	fmt.Println("MTR Lite")
}
```

Execute:

```bash
go run .
```

Saída esperada:

```text
MTR Lite
```

Compile o binário:

```bash
go build -o mtr-lite
```

No Windows:

```powershell
go build -o mtr-lite.exe
```

---

## 3. Receber o host por argumento

Substitua o conteúdo de `main.go` por:

```go
package main

import (
	"fmt"
	"os"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Println("Uso: mtr-lite <host-ou-ip>")
		os.Exit(1)
	}

	target := os.Args[1]
	fmt.Printf("Alvo: %s\n", target)
}
```

Execute:

```bash
go run . google.com
```

Saída esperada:

```text
Alvo: google.com
```

### O que aprendemos aqui

- `package main` indica um programa executável.
- `func main()` é o ponto de entrada.
- `os.Args` contém os argumentos da linha de comando.
- `os.Exit(1)` encerra com erro.

---

## 4. Resolver DNS IPv4 e IPv6

Crie a pasta `internal/dns`:

```bash
mkdir -p internal/dns
```

No Windows PowerShell:

```powershell
mkdir internal\dns
```

Crie o arquivo `internal/dns/resolve.go`:

```go
package dns

import (
	"net"
)

type ResolveResult struct {
	Host string
	IPs  []net.IP
}

func Resolve(host string) (*ResolveResult, error) {
	ips, err := net.LookupIP(host)
	if err != nil {
		return nil, err
	}

	return &ResolveResult{
		Host: host,
		IPs:  ips,
	}, nil
}
```

Atualize o `main.go`:

```go
package main

import (
	"fmt"
	"os"

	"mtr-lite/internal/dns"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Println("Uso: mtr-lite <host-ou-ip>")
		os.Exit(1)
	}

	target := os.Args[1]

	result, err := dns.Resolve(target)
	if err != nil {
		fmt.Printf("Erro ao resolver %s: %v\n", target, err)
		os.Exit(1)
	}

	fmt.Printf("Host: %s\n", result.Host)
	fmt.Println("IPs encontrados:")

	for _, ip := range result.IPs {
		version := "IPv6"
		if ip.To4() != nil {
			version = "IPv4"
		}

		fmt.Printf("- %s (%s)\n", ip.String(), version)
	}
}
```

Execute:

```bash
go run . google.com
```

### O que aprendemos aqui

- Criamos um pacote interno em `internal/dns`.
- `net.LookupIP()` resolve IPv4 e IPv6.
- `ip.To4() != nil` identifica IPv4.
- Em Go, uma função pode retornar valor e erro: `result, err := ...`.

---

## 5. Selecionar IPv4 ou IPv6 por flag

Agora vamos adicionar flags.

Atualize o `main.go`:

```go
package main

import (
	"flag"
	"fmt"
	"net"
	"os"

	"mtr-lite/internal/dns"
)

func main() {
	ipv4Only := flag.Bool("4", false, "usar apenas IPv4")
	ipv6Only := flag.Bool("6", false, "usar apenas IPv6")
	flag.Parse()

	if flag.NArg() < 1 {
		fmt.Println("Uso: mtr-lite [-4|-6] <host-ou-ip>")
		os.Exit(1)
	}

	if *ipv4Only && *ipv6Only {
		fmt.Println("Use apenas uma opção: -4 ou -6")
		os.Exit(1)
	}

	target := flag.Arg(0)

	result, err := dns.Resolve(target)
	if err != nil {
		fmt.Printf("Erro ao resolver %s: %v\n", target, err)
		os.Exit(1)
	}

	selectedIPs := filterIPs(result.IPs, *ipv4Only, *ipv6Only)
	if len(selectedIPs) == 0 {
		fmt.Println("Nenhum IP encontrado para o filtro informado")
		os.Exit(1)
	}

	fmt.Printf("Host: %s\n", result.Host)
	fmt.Println("IPs selecionados:")

	for _, ip := range selectedIPs {
		version := "IPv6"
		if ip.To4() != nil {
			version = "IPv4"
		}

		fmt.Printf("- %s (%s)\n", ip.String(), version)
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
```

Teste:

```bash
go run . -4 google.com
```

```bash
go run . -6 google.com
```

### O que aprendemos aqui

- `flag.Bool()` cria flags booleanas.
- `flag.Parse()` processa os argumentos.
- `flag.Arg(0)` pega o primeiro argumento que não é flag.
- `[]net.IP` é uma slice, parecida com lista/array dinâmico.

---

## 6. Ping simples com pacote externo

Para ICMP, vamos usar o pacote oficial complementar do Go:

```bash
go get golang.org/x/net/icmp
go get golang.org/x/net/ipv4
go get golang.org/x/net/ipv6
```

Crie a pasta:

```bash
mkdir -p internal/ping
```

Crie `internal/ping/ping.go`:

```go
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
	messageType := ipv6.ICMPTypeEchoRequest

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
```

> Observação importante: ICMP pode exigir permissão elevada. No Linux, pode precisar executar com `sudo`. No Windows, pode precisar abrir o terminal como Administrador.

Atualize o `main.go` para testar um ping:

```go
package main

import (
	"flag"
	"fmt"
	"net"
	"os"
	"time"

	"mtr-lite/internal/dns"
	"mtr-lite/internal/ping"
)

func main() {
	ipv4Only := flag.Bool("4", false, "usar apenas IPv4")
	ipv6Only := flag.Bool("6", false, "usar apenas IPv6")
	flag.Parse()

	if flag.NArg() < 1 {
		fmt.Println("Uso: mtr-lite [-4|-6] <host-ou-ip>")
		os.Exit(1)
	}

	if *ipv4Only && *ipv6Only {
		fmt.Println("Use apenas uma opção: -4 ou -6")
		os.Exit(1)
	}

	target := flag.Arg(0)

	result, err := dns.Resolve(target)
	if err != nil {
		fmt.Printf("Erro ao resolver %s: %v\n", target, err)
		os.Exit(1)
	}

	selectedIPs := filterIPs(result.IPs, *ipv4Only, *ipv6Only)
	if len(selectedIPs) == 0 {
		fmt.Println("Nenhum IP encontrado para o filtro informado")
		os.Exit(1)
	}

	ip := selectedIPs[0]
	fmt.Printf("Ping em %s...\n", ip.String())

	pingResult := ping.Once(ip, 1, 2*time.Second)
	if !pingResult.Success {
		fmt.Printf("Falha: %s\n", pingResult.ErrorMsg)
		os.Exit(1)
	}

	fmt.Printf("Resposta de %s: seq=%d tempo=%s\n", pingResult.IP, pingResult.Seq, pingResult.RTT)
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
```

Teste:

```bash
sudo go run . -4 8.8.8.8
```

No Windows, execute o terminal como Administrador:

```powershell
go run . -4 8.8.8.8
```

---

## 7. Fazer múltiplos pings

Vamos adicionar uma flag `-c` para quantidade.

Atualize o início do `main.go`:

```go
count := flag.Int("c", 4, "quantidade de pacotes")
ipv4Only := flag.Bool("4", false, "usar apenas IPv4")
ipv6Only := flag.Bool("6", false, "usar apenas IPv6")
flag.Parse()
```

Substitua o trecho do ping por:

```go
fmt.Printf("PING %s (%s):\n", target, ip.String())

sent := 0
received := 0

for seq := 1; seq <= *count; seq++ {
	sent++
	pingResult := ping.Once(ip, seq, 2*time.Second)

	if !pingResult.Success {
		fmt.Printf("seq=%d falha: %s\n", seq, pingResult.ErrorMsg)
	} else {
		received++
		fmt.Printf("seq=%d resposta de %s tempo=%s\n", pingResult.Seq, pingResult.IP, pingResult.RTT)
	}

	time.Sleep(1 * time.Second)
}

loss := float64(sent-received) / float64(sent) * 100
fmt.Printf("\n--- estatísticas ---\n")
fmt.Printf("enviados=%d recebidos=%d perda=%.1f%%\n", sent, received, loss)
```

Teste:

```bash
sudo go run . -4 -c 5 8.8.8.8
```

---

## 8. Refatorar para deixar o código mais organizado

Neste ponto, o `main.go` já começou a misturar muita coisa. Vamos criar um pacote `internal/app`.

Crie:

```bash
mkdir -p internal/app
```

Crie `internal/app/app.go`:

```go
package app

import (
	"fmt"
	"net"
	"time"

	"mtr-lite/internal/dns"
	"mtr-lite/internal/ping"
)

type Options struct {
	Target   string
	IPv4Only bool
	IPv6Only bool
	Count    int
}

func RunPing(opts Options) error {
	result, err := dns.Resolve(opts.Target)
	if err != nil {
		return fmt.Errorf("erro ao resolver %s: %w", opts.Target, err)
	}

	selectedIPs := filterIPs(result.IPs, opts.IPv4Only, opts.IPv6Only)
	if len(selectedIPs) == 0 {
		return fmt.Errorf("nenhum IP encontrado para o filtro informado")
	}

	ip := selectedIPs[0]
	fmt.Printf("PING %s (%s):\n", opts.Target, ip.String())

	sent := 0
	received := 0

	for seq := 1; seq <= opts.Count; seq++ {
		sent++
		pingResult := ping.Once(ip, seq, 2*time.Second)

		if !pingResult.Success {
			fmt.Printf("seq=%d falha: %s\n", seq, pingResult.ErrorMsg)
		} else {
			received++
			fmt.Printf("seq=%d resposta de %s tempo=%s\n", pingResult.Seq, pingResult.IP, pingResult.RTT)
		}

		time.Sleep(1 * time.Second)
	}

	loss := float64(sent-received) / float64(sent) * 100
	fmt.Printf("\n--- estatísticas ---\n")
	fmt.Printf("enviados=%d recebidos=%d perda=%.1f%%\n", sent, received, loss)

	return nil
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
```

Agora simplifique o `main.go`:

```go
package main

import (
	"flag"
	"fmt"
	"os"

	"mtr-lite/internal/app"
)

func main() {
	count := flag.Int("c", 4, "quantidade de pacotes")
	ipv4Only := flag.Bool("4", false, "usar apenas IPv4")
	ipv6Only := flag.Bool("6", false, "usar apenas IPv6")
	flag.Parse()

	if flag.NArg() < 1 {
		fmt.Println("Uso: mtr-lite [-4|-6] [-c quantidade] <host-ou-ip>")
		os.Exit(1)
	}

	if *ipv4Only && *ipv6Only {
		fmt.Println("Use apenas uma opção: -4 ou -6")
		os.Exit(1)
	}

	opts := app.Options{
		Target:   flag.Arg(0),
		IPv4Only: *ipv4Only,
		IPv6Only: *ipv6Only,
		Count:    *count,
	}

	if err := app.RunPing(opts); err != nil {
		fmt.Printf("Erro: %v\n", err)
		os.Exit(1)
	}
}
```

Teste novamente:

```bash
sudo go run . -4 -c 5 8.8.8.8
```

---

## 9. Criar estrutura futura para traceroute

O traceroute real será uma etapa mais avançada porque envolve TTL/hop-limit e leitura de respostas ICMP intermediárias.

Por enquanto, vamos criar a estrutura do pacote.

```bash
mkdir -p internal/traceroute
```

Crie `internal/traceroute/traceroute.go`:

```go
package traceroute

import (
	"net"
	"time"
)

type Hop struct {
	Number   int
	Address  net.IP
	Hostname string
	RTT      time.Duration
	Success  bool
	ErrorMsg string
}

type Options struct {
	Target  net.IP
	MaxHops int
	Timeout time.Duration
}

func Run(opts Options) ([]Hop, error) {
	// Implementação futura.
	// Próximo passo do laboratório:
	// - enviar pacote com TTL crescente
	// - capturar ICMP Time Exceeded
	// - parar quando chegar ao destino
	return []Hop{}, nil
}
```

### Objetivo desta etapa

Mesmo sem implementar o traceroute agora, já separamos o domínio do problema:

- `ping` mede resposta do destino.
- `dns` resolve nomes.
- `traceroute` descobre caminho.
- `app` coordena o fluxo.
- `main` só lê flags e chama a aplicação.

Essa separação será importante quando criarmos a GUI.

---

## 10. Adicionar modo de saída JSON

Para uma futura interface Wails, é útil que o core consiga retornar dados estruturados.

Crie `internal/app/models.go`:

```go
package app

import "time"

type PingSummary struct {
	Target     string        `json:"target"`
	IP         string        `json:"ip"`
	Sent       int           `json:"sent"`
	Received   int           `json:"received"`
	Loss       float64       `json:"loss"`
	Results    []PingLine    `json:"results"`
	TotalTime  time.Duration `json:"total_time"`
}

type PingLine struct {
	Seq      int    `json:"seq"`
	IP       string `json:"ip"`
	RTTMs    int64  `json:"rtt_ms"`
	Success  bool   `json:"success"`
	ErrorMsg string `json:"error_msg,omitempty"`
}
```

Depois, como exercício, altere `RunPing` para montar e retornar um `PingSummary` em vez de apenas imprimir direto.

Este é um bom ponto para pedir ao Codex:

```text
Refatore o pacote internal/app para que RunPing retorne um PingSummary em vez de imprimir direto no terminal. Depois ajuste main.go para imprimir o resultado em modo texto.
```

---

## 11. Compilar para Windows e Linux

### Compilar no Linux para Linux

```bash
go build -o mtr-lite
```

### Compilar no Windows para Windows

```powershell
go build -o mtr-lite.exe
```

### Cross-compile Linux gerando Windows

```bash
GOOS=windows GOARCH=amd64 go build -o mtr-lite.exe
```

### Cross-compile Windows gerando Linux

No PowerShell:

```powershell
$env:GOOS="linux"
$env:GOARCH="amd64"
go build -o mtr-lite
```

Depois remova as variáveis se quiser:

```powershell
Remove-Item Env:GOOS
Remove-Item Env:GOARCH
```

---

## 12. Próximas melhorias sugeridas

Depois que a versão de ping estiver funcionando, siga esta ordem:

### 12.1 Melhorar estatísticas

Adicionar:

- menor RTT;
- maior RTT;
- média;
- jitter simples;
- perda percentual.

### 12.2 Resolver PTR/reverso

Para cada IP:

```go
names, err := net.LookupAddr(ip.String())
```

### 12.3 WHOIS

Implementar consulta TCP na porta 43:

```text
whois.iana.org:43
```

Fluxo básico:

1. Consulta IANA.
2. Descobre o servidor WHOIS responsável.
3. Consulta o servidor responsável.
4. Extrai ASN, organização, país e bloco.

### 12.4 Traceroute

Implementar:

- TTL inicial 1;
- TTL máximo 30 ou 64;
- 3 probes por hop;
- captura de ICMP Time Exceeded;
- parada ao receber Echo Reply do destino.

### 12.5 Modo MTR

Rodar traceroute continuamente e atualizar estatísticas por hop:

- enviados;
- recebidos;
- perda;
- último RTT;
- melhor RTT;
- pior RTT;
- média;
- jitter.

### 12.6 Interface gráfica

Quando a CLI estiver estável:

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@latest
```

Criar projeto Wails:

```bash
wails init -n mtr-lite-gui -t react
```

A ideia será reaproveitar os pacotes:

```text
internal/dns
internal/ping
internal/traceroute
internal/whois
```

E chamar pelo React:

```javascript
const result = await RunPing("8.8.8.8")
```

---

## 13. Checklist da versão Lite

A primeira versão útil deve ter:

- [ ] Binário Windows/Linux.
- [ ] Argumento de destino.
- [ ] Flag `-4`.
- [ ] Flag `-6`.
- [ ] Flag `-c`.
- [ ] Resolução DNS.
- [ ] Ping IPv4.
- [ ] Ping IPv6.
- [ ] Estatísticas básicas.
- [ ] Saída em texto.
- [ ] Saída JSON.

---

## 14. Checklist da versão MTR

Depois da versão Lite:

- [ ] Traceroute IPv4.
- [ ] Traceroute IPv6.
- [ ] TTL/hop limit configurável.
- [ ] Estatísticas por hop.
- [ ] Modo contínuo.
- [ ] Resolução reversa opcional.
- [ ] WHOIS por hop.
- [ ] ASN por hop.
- [ ] Exportação CSV/JSON.
- [ ] Gráfico de latência.
- [ ] Gráfico de perda.
- [ ] Interface Wails + React.

---

## 15. Prompts úteis para usar com o Codex

### Refatoração

```text
Revise este projeto Go e proponha uma refatoração simples mantendo a estrutura didática para iniciante.
```

### Implementação de estatísticas

```text
Implemente estatísticas de ping com min, max, média, perda e jitter simples. Mantenha o código fácil de entender para alguém aprendendo Go.
```

### JSON

```text
Adicione uma flag --json para imprimir o resultado em JSON, sem quebrar a saída textual atual.
```

### Traceroute

```text
Implemente traceroute IPv4 no pacote internal/traceroute usando TTL incremental. Explique cada parte do código com comentários curtos.
```

### Windows/Linux

```text
Revise este código para compatibilidade com Windows e Linux, especialmente na parte de ICMP, permissões e build.
```

---

## 16. Observações importantes sobre ICMP

Ping e traceroute não são apenas “requisições normais” de rede.

Eles usam ICMP e, dependendo do sistema operacional, podem precisar de permissões especiais.

No Linux, normalmente:

```bash
sudo ./mtr-lite -4 8.8.8.8
```

Ou configurar capability:

```bash
sudo setcap cap_net_raw+ep ./mtr-lite
```

No Windows:

- execute como Administrador se necessário;
- alguns antivírus/firewalls podem bloquear comportamento de rede baixo nível;
- assinar o executável futuramente ajuda a reduzir alertas de segurança.

---

## 17. Direção recomendada

Não comece pela GUI.

Ordem recomendada:

```text
1. CLI ping simples
2. DNS IPv4/IPv6
3. Estatísticas
4. JSON
5. Traceroute
6. MTR contínuo
7. WHOIS/ASN
8. GUI com Wails + React
9. Instalador/assinatura/cross-build
```

Isso evita misturar aprendizado de Go, rede baixo nível, React, empacotamento e interface gráfica ao mesmo tempo.

