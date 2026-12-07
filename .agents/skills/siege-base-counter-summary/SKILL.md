---
name: siege-base-counter-summary
description: "Analisa rapidamente bases capturadas pelo SWEX/SWEX-NG, cruza counters e builds do snapshot local, oferece adaptações conservadoras quando falta counter exato e produz resumos para WhatsApp. Não use para pesquisa externa, Guia Visual ou cadastro."
---

# Siege Base Counter Summary

Transforme capturas de torre de Siege em mensagens curtas para a guilda. Este fluxo é local, rápido e somente leitura: não pesquisa counters, não consulta o Supabase, não abre navegador ou vídeos, não salva registros e não gera Guia Visual.

## Caminho rápido obrigatório

No diretório do projeto, execute uma única vez:

```bash
npm run siege:summary -- --json
```

O comando faz todo o trabalho determinístico:

- lê as capturas do SWEX-NG;
- isola a partida ativa pelo `match_id`;
- ignora bases aliadas, cliques repetidos e trocas equivalentes por `skillGroupId`;
- reconstrói e agrupa as defesas;
- cruza cada trio, na ordem dos slots, com `data/local-cache/siege-snapshot.json`;
- considera as alternativas registradas em cada slot da defesa;
- usa somente counters ativos, ordena os comprovados antes dos que precisam de teste e limita a três;
- quando não há counter exato, procura uma defesa local com o mesmo líder e 2/3 monstros em comum;
- inclui abaixo de cada counter somente os dados estruturados de build já registrados;
- inclui um link direto para o counter publicado na Vercel;
- devolve em `whatsapp` o texto já pronto para copiar.

Não releia manualmente todas as capturas, o catálogo ou o snapshot quando o comando concluir com sucesso. Use `bases` somente se precisar explicar um detalhe do texto pronto.

### Snapshot indisponível ou vencido

O snapshot precisa existir, passar na validação de integridade e ter no máximo 26 horas. Se o comando informar que ele está ausente, inválido ou vencido:

- não consulte o Supabase;
- não execute `npm run sync:supabase-snapshot` sem pedido explícito;
- não pesquise em nenhuma fonte;
- informe brevemente que o cache local não está disponível ou atualizado e encerre.

## Regra absoluta sobre counters

Jamais use `siege-counter-research`, busca web, SWGT, YouTube, Discord, transcrição, conhecimento próprio ou qualquer fonte externa nesta skill.

Para cada defesa:

- priorize sempre counters ativos da defesa exata;
- somente quando não houver counter exato ativo, aceite um counter adaptado de outra defesa registrada que tenha o mesmo líder e exatamente mais um monstro em comum (`2/3`);
- considere os dois não-líderes sem exigir a mesma ordem e respeite as equivalências/alternativas já registradas no snapshot;
- nunca adapte quando o líder for diferente, quando houver apenas `1/3` em comum ou por semelhança de função, elemento, nome ou estratégia;
- marque todo fallback como `⚠️ Adaptado`, mostre a defesa de origem e a indicação `2/3 monstros em comum`;
- explique na legenda: `⚠️ Adaptado = counter de defesa parecida; use por sua conta e risco`;
- se não houver counter exato nem adaptação válida, mantenha exatamente `Nenhum counter registrado localmente.`;
- gere o link de cada registro como `https://arkhaeon-siege-teams.vercel.app/counter/{shortId}`;
- se o counter não possuir `shortId`, use como fallback `https://arkhaeon-siege-teams.vercel.app/defense/{defenseShortId}`;
- para counters adaptados, o link deve abrir o counter original usado como referência, nunca fingir que existe uma página para a defesa capturada;
- o link é sempre complementar: mostre primeiro todo o core registrado de runas, stats, tune e artefatos e deixe `🔗 Mais detalhes` como a última linha do counter;
- nunca reduza ou omita o core porque existe um link;
- para cada monstro, mostre quando existirem: sets, slots principais 2/4/6, metas de stats, ajuste de SPD e artefatos;
- trate HP, ATK, DEF e SPD como bônus mínimos (`+`) e CR, CD, RES e ACC como metas percentuais totais;
- omita campos ausentes, especialmente slots 2/4/6; nunca os deduza a partir dos stats.

O campo `snapshot.generatedAt` registra a sincronização usada. Informe esse horário apenas quando a atualidade dos dados for relevante ou quando o usuário perguntar.

## Entrega e confirmação da fila

Entregue primeiro o valor de `whatsapp` em um bloco copiável, sem tabelas, links ou explicações extensas. Se não houver bases pendentes, diga apenas que não há base inimiga nova ou alterada para analisar.

Depois de preparar com sucesso todos os resumos retornados, confirme a fila antes da resposta final:

```bash
npm run siege:batch -- --ack-all
```

Não confirme a fila se o comando falhar, se o snapshot estiver indisponível/vencido ou se algum resumo não puder ser entregue.

## Contexto preservado pelo comando

O comando mantém `.siege-batch/state.json` e `.siege-batch/latest.json`. A identificação da base segue estas regras:

- usa o número visível quando o matchup prova o mapeamento; caso contrário preserva o interno;
- determina posse pela guilda participante e ignora aliadas;
- só informa amarelo/vermelho quando isso aparece no matchup;
- só marca `Nat4` com evidência explícita; somente monstros Nat4 não bastam;
- não expõe `guild_id`, `wizard_id` ou nomes de jogadores.

## Limites

- Não pesquise counters, nem como fallback.
- Não consulte nem altere o Supabase.
- Não atualize o snapshot automaticamente.
- Não invente counters ou campos ausentes.
- Não gere HTML, PNG ou Guia Visual.
- Não faça commit ou deploy.
