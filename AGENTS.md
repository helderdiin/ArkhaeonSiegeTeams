# ARKHÆON Siege Teams

## Imagens de referência de counters

Quando o usuário pedir **“monte uma imagem de referência para o counter X”** ou uma variação claramente equivalente:

1. Leia e use `prompts/counter-reference-image.md` como prompt-mestre.
2. Resolva os dados do counter no projeto/Supabase; nunca invente campos ausentes.
3. Monte a arte de forma determinística em HTML/CSS, usando o sistema visual do prompt e um canvas fixo de **1536 × 1024 px**. Não peça a uma IA generativa para redesenhar a composição ou os personagens.
4. Insira diretamente os PNGs originais do catálogo local, preservando seus pixels; permita apenas escala, enquadramento e borda elemental.
5. Quando o catálogo marcar duas versões como a mesma identidade por `equivalence.variantIds` — normalmente uma versão própria de Summoners War e sua versão collab — trate-as como **um único monstro lógico**. Mostre um único retrato dividido verticalmente em 50%/50%, seguindo o componente Web `.split-monster-portrait`: versão canônica de SW à esquerda, versão collab à direita e divisor vertical discreto. Não use `OU`, dois retratos independentes, slot alternativo ou dois conjuntos de badges.
6. Use o PNG oficial de elemento de `dist/assets/ui/elements/` no canto superior direito de todo retrato e o PNG oficial de Leader Skill de `dist/assets/ui/leader-skills/` no canto inferior esquerdo do primeiro slot quando o monstro possuir essa habilidade. Em retratos divididos, use apenas um badge de elemento e um badge de Leader Skill para a identidade lógica. Nunca use coroa, emoji ou ícone genérico como substituto.
7. Mantenha esses badges legíveis e proporcionais também nas alternativas: eles não podem ocultar a área central do retrato, o nome ou um ao outro.
8. Renderize o HTML no navegador com viewport de **1536 × 1024 px** e capture o PNG final no mesmo tamanho.
9. Se o asset original não puder ser usado, mostre apenas nome e elemento. Nunca gere um monstro substituto.
10. Rejeite qualquer saída que invente, reinterprete ou estilize a aparência de um monstro.
11. Valide no DOM que não existe overflow, que todas as imagens carregaram e que o documento mede exatamente **1536 × 1024 px**.
12. Sempre inclua os dados de artefatos de cada monstro na área de build quando eles existirem no counter; se não houver dados, omita esse conteúdo sem inventar recomendações.
13. Inspecione visualmente o PNG e valide nomes, elementos, Leader Skill, badges elementais, stats, runas, artefatos, ordem, riscos, alternativas, retratos divididos e autoria antes de entregar.
14. Salve o HTML-fonte e o PNG final em `dist/assets/counter-references/`, com nomes descritivos e correspondentes.
15. Não integre a imagem à UI, faça commit ou deploy sem um pedido explícito.

## Cache local de counters e defesas

Para perguntas sobre counters, defesas ou dados colaborativos durante uma conversa:

1. Consulte primeiro `data/local-cache/siege-snapshot.json` quando o arquivo existir e tiver sido gerado há no máximo 26 horas.
2. O snapshot é somente leitura e já contém defesas, counters ativos e inativos, builds, comentários, histórico de edições e nomes localizados dos monstros.
3. Consulte o Supabase diretamente apenas quando o snapshot estiver ausente, vencido ou não contiver os dados necessários.
4. Informe o horário de `generatedAt` quando a atualidade dos dados for relevante.
5. Nunca invente campos ausentes nem use `data/local-cache/.supabase-session.json` como fonte de dados.
6. Para atualizar manualmente o snapshot, execute `npm run sync:supabase-snapshot`.
7. O snapshot e a sessão local são privados, ignorados pelo Git e não devem ser incluídos em commits.
