---
name: siege-preflight
description: "Prepara uma nova Summoners War Siege quando o usuário disser que a Siege está começando: inspeciona captures, pede aprovação antes de apagar os JSONs antigos e reiniciar o batch, aguarda `ready` e então encaminha os novos captures ao resumo de bases."
---

# Siege Preflight

Faça o bootstrap rápido de uma nova Siege sem misturar capturas ou estado da partida anterior.

## Ao iniciar uma nova Siege

Quando o usuário disser algo equivalente a “iniciando uma Siege”, “nova Siege começando” ou “vamos começar a Siege”:

1. Execute somente a prévia:

```bash
npm run siege:preflight -- --json
```

2. Informe quantos JSONs existem na raiz de `captures`, se há estado anterior do batch e que a exclusão será permanente.
3. Peça aprovação explícita para as duas ações em uma pergunta curta: apagar os captures antigos e reiniciar o estado do batch.
4. Não execute `--apply` no mesmo turno da solicitação inicial. Espere a resposta do usuário.

Depois de uma aprovação inequívoca, execute:

```bash
npm run siege:preflight -- --apply --json
```

O script apaga permanentemente somente os arquivos `*.json` da raiz de captures, reinicia o estado do batch, remove o relatório anterior e grava `.siege-preflight/ready.json` com `awaiting_captures`.

Encerre confirmando que o warmup terminou e peça ao usuário para dizer `ready` depois de abrir as bases desejadas no SWEX-NG.

## Quando o usuário disser ready

Execute:

```bash
npm run siege:preflight -- --status --json
```

- Se não houver preparação ativa, não limpe nada automaticamente; explique que o preflight ainda precisa ser iniciado.
- Se houver preparação, mas nenhum JSON novo, diga que ainda não chegou nenhum capture e continue aguardando.
- Se houver JSONs novos, carregue a skill `siege-base-counter-summary` e execute o fluxo normal de resumo das bases. O preflight não interpreta counters por conta própria.

## Segurança

- Nunca use exclusão recursiva; apague apenas a lista explícita de `*.json` encontrada na raiz de captures.
- Nunca apague ou mova arquivos que não sejam `*.json` da raiz de captures.
- Nunca execute `--apply` sem aprovação explícita no turno anterior ou atual.
- A aprovação vale apenas para uma preparação; uma nova limpeza exige nova aprovação.
- Não confirme a fila de bases, não consulte counters e não atualize Supabase durante o preflight.
- Não faça commit ou deploy.
