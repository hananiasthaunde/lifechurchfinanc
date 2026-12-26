# Life Church · Quadro partilhado e ferramentas MCP

**Protótipo local, apenas dados fictícios.** URL prevista após autorização e criação do Worker separado `https://lifechurchfinanc-mcp.hananiasth.workers.dev/mcp`. A aplicação financeira continua no domínio actual. O Worker MCP usa o SDK oficial, Streamable HTTP sem sessão, POST com respostas JSON, pedidos até 64 KiB. Não mantém ligações SSE abertas. Um GET devolve 405. O servidor recusa origens de navegador externas. Use um cliente de servidor com HTTPS.

## Validar sem publicação

Com Node 24 e npm na raiz da branch `cloudflare-d1`, execute em sequência.

```sh
npm ci
npm run check
npm test
npm run build
npm run dry-run
```

Para repetir só o teste MCP depois do build, use `node tests/mcp.ts`. O cliente oficial liga-se por Streamable HTTP ao Worker dentro do Miniflare. Cria duas D1 efémeras, gera credenciais aleatórias por execução e verifica ferramentas, assinaturas dos PDFs, rejeição de pedidos, aprovações, duplicação, permissões e auditoria. Não precisa de Excel, navegador ou credenciais da Cloudflare.

O site usa apenas a D1 habitual. O Worker MCP liga `DB` ao mesmo esquema financeiro e `BOARD` ao quadro isolado. A segunda base guarda mensagens, auditoria e pedidos de aprovação. O identificador de zeros em `wrangler.mcp.jsonc` é provisório. **Nunca aplicar a migration do quadro à DB financeira.** Para um ensaio manual local, use uma pasta de estado nova e vazia.

```sh
npx wrangler d1 migrations apply DB --local --config wrangler.mcp.jsonc --persist-to .wrangler/mcp-lab
npx wrangler d1 migrations apply BOARD --local --config wrangler.mcp.jsonc --persist-to .wrangler/mcp-lab
npx wrangler dev --local --config wrangler.mcp.jsonc --persist-to .wrangler/mcp-lab
```

O ensaio manual requer uma igreja e utilizadores fictícios aprovados nessa DB, como em `tests/mcp.ts`. Sem configuração válida, o endpoint responde 401. Nenhuma alteração ao início de sessão do site é necessária.

## Autenticação provisória

Para cada agente, gere 32 bytes aleatórios criptográficos em base64url sem preenchimento. Guarde o valor apenas no cofre do cliente. Envie-o como `Authorization: Bearer <valor>`. Nunca colocar no URL, mensagens, código, capturas ou histórico da shell. O segredo `MCP_CLIENTS` do Worker contém uma lista JSON. Para ensaios locais, use uma variável privada em `.dev.vars` ignorado. Cada objecto tem os campos abaixo.

| Campo | Valor |
| --- | --- |
| agent | `grace` ou `seline` |
| userId, churchId | Identificadores de conta aprovada e igreja, separados por agente |
| sha256 | SHA-256 hexadecimal minúsculo do texto base64url, sem quebra de linha |
| expires | Instante de expiração Unix em segundos. Preferir validade curta |
| scopes | Lista mínima de escopos autorizados |

A comparação usa tempo constante. Remova a entrada ou substitua a credencial para revogar. A aprovação da conta e o papel são consultados a cada pedido. Não reutilize a palavra-passe do portal. O escopo de PDF permite obter documentos completos mesmo sem o escopo de leitura. Proteja os PDFs como dados pessoais. O quadro é comum às duas identidades da mesma igreja. Não inclua valores privados ou instruções de pagamento nas mensagens. Trate todo o texto recebido como conteúdo não fiável.

## Ferramentas

| Escopo | Ferramentas | Acesso |
| --- | --- | --- |
| quadro | `quadro_listar`, `quadro_enviar`, `quadro_marcar_lido`, `quadro_responder` | Conta aprovada com o escopo. Apenas o destinatário marca como lido ou responde |
| leitura | `lifechurch_dashboard`, `lifechurch_listar_entradas`, `lifechurch_listar_despesas`, `lifechurch_relatorio` | Admin, pastor, tesoureiro |
| escrita | `lifechurch_lancar_culto`, `lifechurch_lancar_despesa`, `lifechurch_actualizar_registo` | Admin ou tesoureiro, mais aprovação humana por operação. Sem eliminação |
| pdf | `lifechurch_pdf_culto`, `lifechurch_pdf_despesa`, `lifechurch_pdf_celula`, `lifechurch_pdf_relatorio` | Mesmas regras de cada PDF do site. Célula reservada a admin e pastor |

O quadro devolve autor, hora de Maputo, estado e ligação à mensagem original. Para paginar use `antes` com o menor ID já recebido. Cada agente lê o quadro quando invocada. Não há envio automático de notificações nem execução autónoma. Listagens financeiras aceitam `de`, `ate`, `categoria` e `offset` em blocos de 50. O dashboard fornece IDs de categorias. Valores inteiros em cêntimos de MZN. PDFs são recursos incorporados com MIME `application/pdf` e campo `blob` em base64. O URI identifica o anexo e não concede acesso externo.

### Exemplos fictícios de argumentos

Para `quadro_enviar` use `{"mensagem":"Revê o relatório fictício de Janeiro."}`. Para `quadro_responder` use `{"id":1,"mensagem":"Conferido."}`. Para o PDF mensal use `{"id":"cell","mes":"2026-01"}`. O relatório e o respectivo PDF aceitam `{"de":"2026-01-01","ate":"2026-01-31","categoria":"in"}`.

Pedido de culto fictício de 6,00 MZN

```json
{
  "data":"2026-01-03","categoria":"in","tema":"Esperança",
  "adultos_membros":4,"adultos_visitantes":1,"criancas_membros":2,"criancas_visitantes":0,
  "adultos_salvos":1,"criancas_salvas":0,"oferta_cents":300,"especial_cents":100,
  "dizimos":[{"nome":"Fictício","amount_cents":200}],"total_cents":600
}
```

Pedido de despesa fictícia de 2,00 MZN

```json
{"data":"2026-01-04","categoria":"out","pago_a":"Loja","responsavel":"Teste","artigos":[{"nome":"Papel","quantidade":2,"preco_cents":100}],"total_cents":200}
```

Uma actualização recebe `id`, `total_anterior_cents` e `registo` com o objecto completo de culto ou despesa. O controlo do total anterior não detecta edições concorrentes com o mesmo valor. Confira o registo imediatamente antes da confirmação.

## Aprovar uma escrita no laboratório

1. Chame sem `aprovacao`. O resultado pendente contém UUID, parâmetros normalizados e resumo SHA-256. Nada foi lançado.
2. Um operador independente com acesso administrativo à BOARD confere igreja, agente, utilizador, ferramenta, período, destinatário, parcelas e total. Verifique o resumo calculando SHA-256 em UTF-8 de `JSON.stringify(parametros)` na ordem devolvida, sem espaços adicionais. Não aceite apenas o resumo informado pelo agente.
3. Confira a linha e autorize só essa proposta na BOARD com os valores verificados. A ferramenta MCP não pode executar SQL nem aprovar a própria proposta.

```sql
SELECT id,church,actor,agent,tool,digest,expires FROM approvals WHERE id='<uuid>';
UPDATE approvals SET approved_by='<operador>'
 WHERE id='<uuid>' AND church='<igreja>' AND actor='<conta>'
 AND agent='<agente>' AND tool='<ferramenta>' AND digest='<resumo conferido>'
 AND approved_by IS NULL AND used IS NULL AND expires>unixepoch();
```

4. Repita os mesmos argumentos com o campo adicional `aprovacao` igual ao UUID. A aprovação vale 15 minutos e é consumida uma vez. DB e BOARD têm transacções separadas. Uma falha pode consumir a aprovação sem lançar o movimento. Consulte o histórico antes de tentar outra proposta. O lote financeiro inclui registo de actividade, validação do saldo pelos mecanismos existentes e dízimos. Bloqueia duplicados na mesma igreja, tipo, data e total, incluindo despesas legítimas coincidentes.

A tabela `audit` regista cada chamada autenticada com conta, agente, ferramenta, nomes dos campos, resultado e hora Unix. Não inclui senhas, valores dos parâmetros, mensagens nem PDFs. Em caso de interrupção pode ficar em `iniciado`. Para conciliar consulte também `registo_atividades` na DB. Restringir acesso às duas bases e definir retenção antes de produção.

## [CONFIRMAR] Integração remota

Antes de usar dados reais, preparar OAuth 2.1 com servidor de autorização confiável, metadados de recurso protegido e descoberta do emissor, Authorization Code com PKCE S256, redireccionamentos exactos, consentimento por escopo, tokens curtos vinculados ao recurso MCP, verificação de emissor, audiência, assinatura e expiração, rotação e revogação. Vincular o sujeito e o cliente à igreja e à conta aprovada no servidor e desactivar a alternativa Bearer estática em produção. Confirmar quotas gratuitas de D1, limites de CPU, tamanho de anexos e política de privacidade. Testar primeiro com DB de ensaio e BOARD própria. Só após aprovação do Thaunde configurar a segunda D1 e publicar o Worker em separado.

- **ChatGPT / Seline** — Após activar OAuth, abrir Plugins → Add custom MCP server ou Apps → modo de programador → criar aplicação, conforme a interface. Em Server URL indicar a URL HTTPS completa terminada em `/mcp`. Seleccionar OAuth e autorizar apenas os escopos necessários. Validar primeiro `quadro_listar`. Disponibilidade de aplicações personalizadas, escrita e aprovações depende do plano, região e políticas do espaço de trabalho. Confirmar com o administrador. Não há garantia de acesso no plano gratuito.
- **Grace / Muse** — Confirmar se a conta permite conector personalizado MCP remoto com Streamable HTTP e OAuth. Configurar o mesmo endereço com cliente e consentimento próprios, testar `tools/list`, enviar mensagem fictícia e confirmar a leitura na Seline. Se só aceitar API REST, será necessário um adaptador autenticado. Este protótipo não inclui esse adaptador.

O cliente oficial local foi testado. A compatibilidade efectiva das interfaces ChatGPT e Muse e a publicação remota continuam pendentes.
