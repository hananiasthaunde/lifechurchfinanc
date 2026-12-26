# Life Church Finanças · Cloudflare Workers e D1

Branch de trabalho `cloudflare-d1`. A publicação fica com a Grace. Qualquer merge para `main` depende da aprovação do Thaunde.

## Documentos A4

| Página | Acção | GET autenticado | Ficheiro |
| --- | --- | --- | --- |
| Entradas | Exportar PDF na linha do culto | `/pdf/culto?id=…` | `relatorio_culto_YYYY-MM-DD.pdf` |
| Despesas | Exportar PDF na linha da compra | `/pdf/despesa?id=…` | `recibo_saida_<id>.pdf` |
| Células ou Presenças | Escolher célula e mês, Baixar PDF | `/pdf/celula?id=…&mes=YYYY-MM` | `relatorio_mensal_<mes>_<celula>.pdf` |
| Relatórios | Aplicar filtros, Exportar PDF | `/pdf/relatorio?de=YYYY-MM-DD&ate=YYYY-MM-DD&categoria=…` | `relatorio_financeiro_YYYY-MM-DD.pdf` |

Os documentos usam o nome da igreja da sessão. Admin e pastor podem obter todos. Tesoureiro pode obter os três financeiros. Membro não tem acesso. A resposta é um anexo PDF privado sem cache. A exportação deixa um registo de actividade. A aplicação mantém CSV e Imprimir.

O relatório financeiro abrange todas as páginas do filtro, com até 500 movimentos. As semanas com movimentos vão de domingo a sábado, cortadas no limite do mês e do filtro. Sem categoria, o saldo inicial desconta do saldo actual todos os movimentos desde a data inicial. Com categoria, o acumulado começa em zero e o saldo actual da conta aparece em separado. Os dízimos estão incluídos nas entradas. Divergências entre as linhas e o total impedem emitir o recibo ou o culto.

A biblioteca interna TypeScript em `src/pdf` escreve PDF 1.4 em memória. `sharp` reduz o logótipo e `pdf-lib` fornece métricas das fontes no build e valida os documentos nos testes. Nenhuma delas precisa de correr no Worker ou no telemóvel. O build gera `src/pdf/assets.ts` localmente. O mesmo motor serve o MCP, sem navegador, R2 ou serviços externos. A ficha de culto, o recibo e a grelha de célula seguem os exemplares Word da igreja em A4 com o logótipo institucional. Os campos extensos remetem para notas numeradas. O culto tem 15 espaços para dízimos por folha e o total aparece na última folha do formulário. A grelha mensal tem 12 membros por página. No recibo a despesa é o total pago, a base e o líquido. O campo de deduções fica em branco porque o sistema não regista deduções separadas. Há suporte para português com fontes base WinAnsi. Caracteres fora do repertório latino suportado são substituídos por `?`. O limite é 32 páginas. Para células, até 384 membros e 200 registos diários por mês, dentro do limite de páginas. Em relatórios grandes reduza o período. O tempo de CPU do plano gratuito precisa de medição em ambiente de teste Cloudflare.

`npm test` gera exemplos fictícios em `output/pdf/`, ignorados pelo Git. O [guia MCP](MCP.md) descreve o segundo Worker, permissões e aprovação humana. O comando `npm run dry-run` simula ambos sem publicar.

## Executar no computador

Utilize Node.js 24, npm e um navegador actual. No PowerShell pode substituir `npm` por `npm.cmd`.

```sh
git switch cloudflare-d1
npm ci
npm run db:migrate
npm run db:check
npm run db:seed
npm run dev
```

Abra [o portal local](http://127.0.0.1:8787/) e use **admin@example.invalid**. O comando `db:seed` imprime uma senha aleatória de demonstração, válida apenas na base local. Repeti-lo muda a senha e invalida as sessões dessa conta. Use numa base de teste. Não envie a saída para logs públicos.

Em base vazia, a demonstração começa com 2 membros activos, entradas de 2 350,00 MZN (incluindo 400,00 de dízimos), despesas de 400,00 MZN e saldo de 1 950,00 MZN. Os nomes, locais e montantes são inventados. O seed é TypeScript, só executa com `--local` e remove o SQL temporário de `.wrangler/` no fim. Não depende dos dumps.

- `GET /api/health` confere os nomes das tabelas da aplicação. O resultado esperado é `{"ok":true,"tables":13}`. As tabelas internas e `d1_migrations` ficam de fora.
- `/` é a página pública. `/login` e `/dashboard` dão acesso à área reservada. A saída é feita por POST em `/logout`.
- O Worker usa TypeScript e Hono com páginas TSX renderizadas no servidor. O build do Wrangler compila o TypeScript do navegador e coloca fontes e ícones locais em `public/build/`. O logótipo vem de `assets/images/Church-1.png`.
- Use HTTPS ao testar fora do endereço local. A autenticação precisa de Web Crypto e de cookies seguros. Não é necessário configurar R2, serviços pagos, uploads, PHP, Composer ou MySQL.

## Verificações

```sh
npm run check
npm test
npm run dry-run
```

`check` verifica o Worker, o cliente, scripts e testes. `npm test` inicia Miniflare com uma D1 efémera e aplica a migration do projecto. Testa sessões e limites de tentativas, permissões, separação entre igrejas, validações, CRUD, cêntimos, reversão de operações, presenças, orçamento, filtros, CSV e actividade. O dry-run prepara o Worker sem publicar.

Com Chrome instalado, o seed aplicado e o servidor local em execução, pode testar o navegador noutra janela de PowerShell 7. A senha é a que o seed mostrou.

```powershell
$env:TEST_PASSWORD = Read-Host -MaskInput "Senha de demonstração"
try { npm.cmd run test:browser } finally { Remove-Item Env:TEST_PASSWORD }
```

Por omissão usa a porta 8787. Para outra porta, defina `TEST_PORT`. As capturas são locais em `test-results/`. O teste percorre 13 páginas em duas larguras, verifica sessões, totais, menu móvel e exclusão dos ficheiros PHP. O browser é iniciado pelo Playwright. Use `TEST_BROWSER=msedge` para o Edge.

## Entrega à Grace

O ficheiro `wrangler.jsonc` aponta para o Worker `lifechurchfinanc`, com binding `DB` para `lifechurchfinanc-db`. A base remota já tem 13 tabelas. A estrutura remota completa não estava no Git.

1. **[CONFIRMAR]** Com a conta correcta autenticada no Wrangler, execute `npm run db:check -- --remote`. É uma consulta de leitura a `sqlite_master` para comparar as definições de tabelas, índices e gatilhos com a migration local. A comparação de texto também pode detectar diferenças de formatação. Confira ainda `npx wrangler d1 migrations list DB --remote`.
2. **Não aplique 0001 sobre a fundação existente.** Em caso de divergência, reconcilie colunas, chaves, restrições, gatilhos e histórico das migrations antes de publicar. A contagem de tabelas, por si só, não garante compatibilidade. Para uma D1 nova e vazia, após conferir o destino, o comando inicial é `npx wrangler d1 migrations apply DB --remote`. Nunca use o seed local na base remota.
3. **[CONFIRMAR]** Definir o aprovisionamento inicial de contas aprovadas e a renovação das senhas. Não há auto-registo. A migração de credenciais é uma operação privada, separada do deploy. O formato da credencial é definido em `src/password.ts` e exemplificado por `scripts/seed.ts`. Nunca introduza uma senha de produção no código ou numa linha de comando.
4. Após validar o schema e o acesso, a Grace pode publicar com `npx wrangler deploy`, verificar [a saúde do Worker](https://lifechurchfinanc.hananiasth.workers.dev/api/health) e testar autenticação, valores e permissões. Medir CPU, latência e uso do D1 no plano gratuito. Os testes locais não medem a utilização real desse plano.

## Permissões provisórias [CONFIRMAR]

| Papel | Acesso dentro da própria igreja |
| --- | --- |
| admin | Todos os módulos, escrita e leitura, exportação e actividade |
| pastor | Consulta financeira, relatórios, exportação e actividade. Gere membros, células e presenças |
| tesoureiro | Gere entradas, despesas, categorias e orçamento. Consulta o painel e exporta relatórios |
| membro | Página pessoal sem saldos, movimentos nem directório de membros |

As contas em `users` e as fichas em `members` são independentes. O vínculo é opcional. Desactivar a ficha altera a contagem de membros. O acesso depende de `users.is_approved`, verificado em cada pedido. Alterar o email de autenticação requer renovar a credencial. Não há gestão de utilizadores pela interface nesta versão.

## Regras e diferenças em relação ao PHP

- Cada registo de entrada em `service_reports` inclui ofertas, ofertas especiais e os dízimos discriminados em `tithes`. Os dízimos já estão no total. Cada despesa agrega itens com quantidade inteira positiva e preço unitário em cêntimos. **[CONFIRMAR]** Quantidades fraccionárias e política de arredondamento.
- Os montantes em MZN são inteiros em cêntimos. A interface aceita vírgula ou ponto decimal, sem separador de milhares. O servidor recalcula os totais e usa operações D1 em lote com o registo de actividade. Gatilhos mantêm o saldo da igreja e uma restrição recusa saldo negativo, incluindo edições e eliminações. Uma eliminação de culto remove os dízimos e presenças associados.
- Categorias pertencem à igreja e distinguem entrada de saída. Datas usam a hora de Maputo. As listagens têm 50 linhas por página. O relatório inclui totais do filtro, impressão da página e CSV de até 5 000 movimentos por exportação.
- O orçamento simplificado guarda uma projecção mensal por ano e categoria e compara com o realizado. Células têm cadastro, líder em texto e associação de membros. A presença nominal é registada por culto, separada dos totais declarados. O PDF mensal combina os registos diários com presenças de culto e correcções por data de `celula_relatorios`. Usa os membros actualmente associados à célula. **[CONFIRMAR]** Histórico de mudanças de célula, associação dos identificadores antigos, fluxo de aprovação e fecho orçamental e vínculo do líder a uma conta.
- As sessões têm duração de 8 horas. O D1 guarda o resumo SHA-256 de um token aleatório de 256 bits. O cookie `__Host-life` tem `Secure`, `HttpOnly`, `SameSite=Lax` e `Path=/`. Os POST validam a origem e o tipo de formulário. Os limites são 8 tentativas por conta e 30 por IP em dez minutos.
- A primeira derivação PBKDF2-HMAC-SHA256 usa 600 000 iterações no navegador e o email normalizado com identificador da aplicação. Para compatibilidade com o PHP, o formulário envia a senha e a prova por HTTPS. Nunca registar o corpo deste pedido. Apenas contas aprovadas com bcrypt PHP de custo 10 passam pela verificação bcrypt no servidor. No primeiro sucesso, o verificador v1 substitui o bcrypt sem mudar a senha. O custo de CPU desse primeiro acesso requer validação no plano gratuito. No Worker, outra derivação usa 10 000 iterações e sal aleatório por conta. O servidor guarda apenas o verificador com versão e sal. Consulte a [referência da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), os [limites de CPU](https://developers.cloudflare.com/workers/platform/limits/) e as [operações em lote D1](https://developers.cloudflare.com/d1/worker-api/d1-database/).

## Dados anteriores [CONFIRMAR]

O dump MySQL com registos de utilizadores e dados financeiros já estava versionado. Foi retirado do índice desta branch. O original permanece no histórico e em outras branches. Rever a exposição do repositório público, restringir o acesso, avaliar a rotação de credenciais e coordenar qualquer limpeza de histórico com o responsável. Nunca carregar o dump como asset nem como migration.

O PHP original continua disponível para consulta. `public/.assetsignore` exclui PHP, SQL e ficheiros ocultos. Use o build do Wrangler com o directório de assets configurado. Não publique a raiz do repositório nem reutilize o procedimento antigo de cPanel para o Worker.
<!-- deploy cloudflare-d1 -->
