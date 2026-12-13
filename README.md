# ARKHÆON Siege Teams

Aplicação interna da guilda ARKHÆON para registrar, validar e consultar counters contra defesas no Siege de Summoners War: Sky Arena.

## Como executar

O projeto é estático e não precisa de instalação:

```bash
python3 -m http.server 4173 --directory dist
```

Abra `http://localhost:4173`.

## Capacidades

- identificação por nick, sem senha;
- catálogo normalizado com IDs internos, IDs Com2uS/SWARFARM, elementos, aliases e imagens; quando existe 2A, a forma antiga é ocultada e seus IDs são redirecionados para a Segunda Despertada;
- versões de colaboração e suas versões permanentes de Summoners War compartilham uma única identidade, podem ser buscadas por qualquer nome/ID e usam um retrato dividido com os dois PNGs originais;
- retratos com indicadores elementais e imagens originais de Leader Skill do catálogo público do SWARFARM;
- defesas são registros compartilhados e cada uma pode reunir vários counters independentes;
- defesas equivalentes são reconhecidas mesmo com slots ou titular/alternativa em outra ordem; composições apenas parecidas exigem uma escolha explícita entre reutilizar a defesa existente ou criar uma nova;
- cadastro exige pelo menos dois monstros no counter e dois na defesa; o terceiro slot de cada lado é opcional e usa o coringa `X` quando não informado;
- plano de jogo, ordem de turno, prioridades, variações, riscos, substituições e evidências ficam estruturados por counter;
- builds recomendadas podem ser informadas por monstro em uma tabela opcional, incluindo runas e metas mínimas de status para titulares e alternativas;
- cada counter pode incluir um vídeo opcional do YouTube, exibido dentro do próprio guia;
- cada counter pode incluir uma imagem de referência opcional, versionada no projeto e exibida abaixo do vídeo;
- alternativas por slot no counter e na defesa, sem duplicar registros;
- um novo counter pode partir de uma defesa existente, mantendo a composição inimiga bloqueada e preenchendo somente a nova proposta;
- busca por monstros do counter ou da defesa, conteúdo textual e filtros de segurança/status;
- compartilhamento por rotas curtas (`/counter/…` e `/defense/…`), com previews específicos para WhatsApp, imagem dinâmica com os retratos reais, status, autor e feedback;
- comentários colaborativos por ataque, com reação opcional `+1` ou `-1` e vídeo opcional do YouTube vinculados ao relato; cada autor pode editar somente os próprios comentários;
- edição colaborativa de qualquer counter, preservando o autor original e registrando editor e horário no histórico;
- estratégias podem ser mantidas no banco como inativas sem aparecer na UI;
- persistência compartilhada no Supabase, com fallback local para desenvolvimento sem configuração remota;

Enquanto a configuração do Supabase não estiver preenchida, os dados continuam somente no `localStorage` do navegador.

## Sincronizar inventário da guilda

Em **Minha conta → Sincronizar inventário**, o membro entra com o login fornecido pela liderança. O primeiro login pode enviar o inventário local já importado. Os próximos imports atualizam a cópia vinculada ao mesmo ID do Summoners War. Em outro dispositivo, **Carregar da nuvem** abre a última cópia. A importação local também funciona sem um login de sincronização.

### Vincular um membro

1. Peça ao membro o número indicado como **ID no jogo** em **Sincronizar inventário**, após importar o SWEX. Confira o ID e a conta antes de vincular.
2. Em **Authentication → Users** no painel do Supabase, use **Add user → Create new user** com o e-mail do membro e uma senha exclusiva. Marque a confirmação automática quando já tiver validado o endereço. Entregue a credencial por um canal privado. Esse fluxo usa o login por senha e dispensa o envio de e-mails pelo Supabase.
3. No **Table Editor → guild_swex_accounts**, crie uma linha com `wizard_id` igual ao ID do jogo, `owner_id` igual ao UUID do usuário em Authentication e `label` com o nick da conta. O mesmo login pode receber mais de uma conta de jogo, cada uma em sua própria linha.

O login da sincronização é separado da sessão anônima usada pelos counters. Revogue o acesso ao inventário marcando `active` como falso. Cadastre um novo vínculo ou transfira o `owner_id` pelo painel só depois de validar a titularidade.

Em **Authentication → URL Configuration**, configure **Site URL** como `https://arkhaeon-siege-teams.vercel.app` e adicione `https://arkhaeon-siege-teams.vercel.app/confirmar-inventario` em **Redirect URLs**. Para contas com confirmação pendente, o botão **Reenviar confirmação** em **Sincronizar inventário** pede um novo e-mail pelo Supabase. O envio depende do provedor SMTP configurado no projeto.

### Recuperar um inventário como administrador

Abra **Storage → guild-swex-inventory** no painel do projeto. Baixe o objeto `<wizard_id>.json.gz` correspondente à conta e extraia seu conteúdo localmente, por exemplo com `gzip -dc <arquivo>.json.gz > inventario.json`. Para consultar tamanho, hash e datas de uma conta, abra os detalhes do objeto no painel. O JSON é o inventário normalizado pelo ARKHÆON e inclui os dados usados nas avaliações.

A função `guild-swex-inventory` guarda um objeto por conta, filtra os campos novamente do lado do servidor e pula a regravação quando o hash é idêntico. Se o export informa sua data de captura, um arquivo mais antigo é rejeitado. A cópia usa gzip, com até 2 MiB comprimidos e 12 MiB descomprimidos. O bucket permite acesso administrativo no painel, e a função valida o login confirmado e o vínculo a cada operação de membro.

O inventário inclui runas, artefatos e relíquias, com os vínculos dos itens equipados ao ID de cada cópia do monstro. `siegeDefenses` guarda as defesas de Siege registradas. `deckPresets` guarda os pré-sets salvos de `deck_list`, incluindo ataques, com o código de modo e a posição no jogo, o líder, a ordem dos monstros e os IDs dos equipamentos registrados. Os códigos de modo são preservados como vieram no export. As relíquias gravadas continuam acessíveis pelo vínculo do monstro quando o pré-set traz só runas e artefatos. Arquivos sem `deck_list`, incluindo backups antigos, continuam válidos e não ganham essa seção retroativamente.

## Régua de avaliação de runas

Edite [siege-rune-assessment.json](dist/data/siege-rune-assessment.json) e recarregue **Minha conta** para experimentar outra régua com o inventário importado.

- As metas de G2 são uma referência interna provisória. Com os exports dos membros, a próxima calibração deve comparar a melhor build de cada pessoa para o mesmo set e função, mantendo a mesma base de stats e a mesma régua de busca. Use a distribuição dessas melhores builds da guilda para revisar as metas por função.
- `profiles` define a função, o monstro de referência, seus stats base de nível 40 e 6★, as metas e a importância relativa de cada stat. O motor normaliza os pesos. Por exemplo, para exigir mais velocidade em suportes, aumente `target` de `spd` em `profiles.support.goals`.
- `assessments` escolhe os sets exibidos, o perfil usado em cada avaliação e as combinações em ordem de preferência. Cada combinação inclui o set avaliado e fecha seis peças. O mesmo set pode aparecer em mais de um perfil. `featured` deixa a avaliação na lista inicial.
- `minimumRuneLevel` e `scoring` controlam a seleção de runas, a nota e as faixas visuais. `secondBuildWeight` é a fração da nota reservada à segunda build. O motor tenta montá-la com outras seis runas da mesma combinação.

As regras do jogo, como bônus de set, arredondamento de ficha e Intangible, ficam no [motor de avaliação](dist/rune-assessment.js). Os testes de extensão e mecânica rodam com `node --test scripts/rune-assessment.test.mjs`.

## Composições e dupes da guilda

A base editável da tela **Minha conta** fica em [siege-guild-compositions.json](dist/data/siege-guild-compositions.json) e [siege-dupe-targets.json](dist/data/siege-dupe-targets.json). Edite um registro por vez e recarregue a página. Use `"active": false` para ocultar um item mantendo seu histórico ou remova o registro da lista. Para adicionar, duplique a estrutura de um registro da mesma lista.

- Em `defenses` e `attacks`, mantenha um `id` único por composição. Cada trio usa três `slots` com `monsterId` do catálogo local. Use `awakenLevel: 2` para exigir 2A e `1` para a forma despertada. As fontes em `guides` guardam a origem das instruções e das propostas de teste. A primeira posição preserva a ordem da ficha de origem; a ordem de turnos tem seus próprios registros.
- O bloco opcional `collaborative` vincula referências aos três slots registrados em `lineup`. Uma referência individual também aceita `"active": false`. Nas defesas, são counters para ensaiar contra o trio. Nos ataques, `builds` traz as metas para aquele confronto, com os slots numerados de 0 a 2. A data da seleção de referências fica em `collaborativeSnapshotAt`.
- Em `targets` e `mentions`, a identidade é o `monsterId`. `min` e `max` dão a meta de quantidade dos prioritários. Para um dupe novo, execute `node scripts/sync-dupe-skill-caps.mjs` para atualizar os limites de habilidade públicos usados na contagem de full skill.
- O cruzamento usa o export no navegador. Para uma defesa salva, a conferência usa suas runas do preset de Siege. Para ataques, a conferência usa a ficha normal registrada no export. Os placares de retenção são históricos da S22 e os testes em amistoso continuam sendo o critério para aprovar uma variante.
- Cada defesa pode ter variantes editáveis em `runeFit.plans` de velocidade, rotação/RNG ou tanque. `roles` usa os perfis de `defenseFit.roles` na régua de runas. Um slot pode sobrescrever `sets`, `goals` e `minimums`. `speedOrder` guarda as sequências de SPD de ficha em índices de 0 a 2. Use `"active": false` também por variante.
- A lista curta simula três builds com os stats base das cópias despertadas de nível 40 e 6★. Exige os sets do plano, um piso por stat e a cobertura mínima do trio. `guidePriorityBonus` dá uma vantagem pequena às defesas principais do guia quando o encaixe é parecido. As recomendações respeitam as cópias e as runas dos outros presets. Cada runa e cópia aparece uma vez na lista curta. O mesmo preset pode reaproveitar as próprias runas. A busca é aproximada e o HP e o SPD da simulação usam apenas runas e bônus individuais de set. As builds ainda passam por teste com os leads, os artefatos e as condições de combate.
- Os ataques usam o mesmo formato de variantes e a política `attackFit`, que reaproveita os perfis comuns e acrescenta funções como snipe, cleave e controle. `matchup` identifica a defesa-alvo e `condition` explica o que precisa funcionar na luta. Use `trialFirst` para deixar visíveis os confrontos que pedem amistoso e `referenceId` para vincular o plano a um counter ativo da base. A lista curta procura cópias distintas, com seis peças por monstro e sem repetir uma runa dentro do trio. A mesma peça pode aparecer em vários pré-sets.

### Artefatos em Minha conta

- O inventário mostra o principal, as linhas secundárias, a raridade e o ID da peça. A nota de Rolls usa os valores de cada substat divididos pela referência de roll máximo, numa escala de oito rolls equivalentes. Encaixe pondera os substats e o principal pela função. As duas notas usam a régua provisória de G2, com corte forte em 4/5 e em desenvolvimento a partir de 3/5. A metodologia foi inspirada no [Arti Lens](https://www.swlens.io/guides/arti-lens) e usa referências de [rolls do jogo](https://www.gacha.gg/summoners-war/mechanics).
- `dist/data/siege-artifact-assessment.json` reúne cortes, funções, pesos e metas de matchup. Em `plans`, use o ID do trio e o da variante em `runeFit.plans`. `slots` aceita índices de 0 a 2 para sobrescrever a função, os pesos e as metas da posição. Use `"active": false` na variante de artefatos para voltar aos pesos genéricos. A variante tanque de Fiona · Vigor 2A · Chamomile prioriza -12% de dano recebido de Vento e -6% de dano crítico recebido por monstro, como metas provisórias para testar contra Lushen. Veja o [guia anti-cleave da guilda](exa-results/siege-defesas-bait-cleave-2026-12-10.md).
- A busca de artefatos roda depois da simulação de runas. Cada build recebe uma peça de elemento e uma de tipo, usando a classificação do [SWARFARM](https://swarfarm.com/api/v2/monsters/) atualizada por `npm run sync:monsters`. As defesas têm reserva exclusiva por peça e podem reaproveitar as do próprio deck. Os ataques podem compartilhar peças entre pré-sets. O inventário também exibe as peças registradas nos pré-sets salvos do export. O score de encaixe ajuda a escolher peças e as metas de sobrevivência continuam sujeitas a amistoso.

## Snapshot local para consultas rápidas

Para consultas durante conversas e análises locais, o projeto mantém uma cópia sanitizada e somente leitura dos dados colaborativos do Supabase:

```bash
npm run sync:supabase-snapshot
```

O comando reutiliza uma sessão anônima local, baixa defesas, counters, builds, comentários e histórico de edições, valida todas as referências e só então substitui o arquivo `data/local-cache/siege-snapshot.json`. A escrita é atômica: se a rede, autenticação ou validação falhar, o último snapshot válido é preservado.

Tanto o snapshot quanto `data/local-cache/.supabase-session.json` são privados e ignorados pelo Git. A rotina usa apenas a chave pública `publishable`; nunca use `secret` ou `service_role`.

## Análise batch das bases da Siege

Com o SWEX-NG configurado para exportar os eventos, o comando abaixo procura cliques de bases ainda não processados:

```bash
npm run siege:batch
```

O batch lê por padrão:

```text
~/Library/Application Support/com.diegomn.swexng/profiles/captures/
```

Ele cruza `GetGuildSiegeBaseDefenseUnitList`, `GetGuildSiegeParticipationInfo` e `GetGuildSiegeMatchupInfo`, resolve os monstros pelo catálogo local e:

- ignora bases aliadas;
- ignora arquivos já processados;
- ignora uma base inimiga que não mudou;
- trata versões de colaboração com o mesmo `skillGroupId` como a mesma assinatura de pesquisa;
- recoloca na fila somente bases inimigas novas ou materialmente alteradas;
- informa quais composições entraram ou saíram quando uma base muda.

O estado e o último relatório ficam em `.siege-batch/`, que é ignorado pelo Git. Uma base permanece pendente até o resumo completo ser entregue. Depois da análise:

```bash
npm run siege:batch -- --ack-all
```

Para inspecionar o relatório normalizado ou testar sem alterar o estado:

```bash
npm run siege:batch -- --json
npm run siege:batch -- --dry-run
```

Eventos `GetGuildSiegeBaseDefenseUnitListPreset` são ignorados por padrão porque representam presets aliados. Para testes explícitos, use `--include-presets`.

## Histórico local pós-Siege

O histórico detalhado das Sieges encerradas fica em `data/private/siege-history/`, sem usar o Supabase. A pasta é local, ignorada pelo Git e separa automaticamente as partidas por guilda. Para normalizar e arquivar a última Siege capturada:

```bash
python .agents/skills/siege-postmortem-summary/scripts/analyze_siege.py --archive --format json
```

Cada `guilds/<guild_slug>/<match_id>` recebe `summary.json`, `manifest.json` e uma pasta `raw/` com os eventos utilizados. `data/private/siege-history/index.json` cataloga todas as partidas. O resumo preserva cada ataque e defesa disponível, além dos agregados por jogador, composição e confronto.

Antes de apagar os captures, valide a integridade:

```bash
python .agents/skills/siege-postmortem-summary/scripts/verify_archive.py --match-id MATCH_ID
```

Um arquivo `partial` não deve substituir um arquivo completo nem justificar a limpeza dos captures.

## Supabase

A primeira migration e o seed oficial estão em:

- `supabase/migrations/20261027020000_initial_schema.sql`
- `supabase/migrations/20261027130000_optional_third_slots.sql`
- `supabase/migrations/20261027160000_strategy_activation.sql`
- `supabase/migrations/20261027180000_strategy_comments.sql`
- `supabase/migrations/20261027210000_strategy_slot_alternatives.sql`
- `supabase/migrations/20261027230000_defenses_and_multiple_counters.sql`
- `supabase/migrations/20261028000000_strategy_build_recommendations.sql`
- `supabase/migrations/20261028010000_strategy_youtube_video.sql`
- `supabase/migrations/20261028020000_windy_alternative_for_gyomei.sql`
- `supabase/migrations/20261028030000_strategy_reference_image.sql`
- `supabase/migrations/20261028040000_eladriel_leo_chow_builds.sql`
- `supabase/migrations/20261028050000_eladriel_leo_chow_reference_image.sql`
- `supabase/migrations/20261028060000_juno_lucia_cayde_builds.sql`
- `supabase/migrations/20261028070000_existing_counter_artifacts.sql`
- `supabase/migrations/20261028080000_platy_shihwa_elucia_builds.sql`
- `supabase/migrations/20261028090000_collaborative_strategy_edits.sql`
- `supabase/migrations/20261028100000_juno_and_platy_reference_images.sql`
- `supabase/migrations/20261028110000_strategy_short_ids.sql`
- `supabase/migrations/20261028120000_strategy_comment_videos.sql`
- `supabase/migrations/20261028130000_defense_identity_and_similarity.sql`
- `supabase/migrations/20261028140000_strategy_comment_editing.sql`
- `supabase/migrations/20261028150000_share_previews.sql`
- `supabase/migrations/20261118090000_collab_monster_equivalence.sql`
- `supabase/seed.sql`

O desenho usa sessões anônimas do Supabase Auth para manter a entrada por nick. Todos os membros autenticados podem criar, comentar e editar qualquer counter. O autor original e o dono do registro são preservados; cada edição grava somente editor e horário em `strategy_edits`, sem armazenar o conteúdo anterior. A exclusão continua restrita ao criador de counters não oficiais, e entradas do seed são protegidas. A defesa é normalizada em uma entidade própria, permitindo vários counters com autores, validações, instruções e feedback independentes.

No navegador deve ser usada somente a chave pública `publishable`, nunca uma chave `secret` ou a antiga `service_role`. O formato esperado está em `dist/supabase-config.example.js`.

### Configuração inicial

1. No painel do Supabase, abra **Authentication → Providers → Anonymous Sign-Ins** e habilite o login anônimo.
2. Abra o **SQL Editor** e execute, em ordem, os arquivos de `supabase/migrations`.
3. Ainda no **SQL Editor**, execute `supabase/seed.sql` para cadastrar as sete comps iniciais. O seed é idempotente e pode ser executado novamente sem duplicá-las.
4. Copie `dist/supabase-config.example.js` para `dist/supabase-config.js` e preencha a URL e a chave `publishable` do projeto.
5. Inicie o servidor local e acesse `http://localhost:4173`.

```bash
cp dist/supabase-config.example.js dist/supabase-config.js
python3 -m http.server 4173 --directory dist
```

O arquivo `dist/supabase-config.js` é ignorado pelo Git. Em um novo computador, ele precisa ser criado novamente.

## Deploy na Vercel

O projeto usa um build mínimo que gera `dist/supabase-config.js` a partir de duas variáveis públicas configuradas na Vercel:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`

O diretório publicado é `dist`. Com a integração Git conectada, pushes na branch `main` atualizam a produção automaticamente.

As rotas compartilháveis são atendidas pelas Vercel Functions em `api/`. Elas usam `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`, consultam somente a RPC sanitizada `get_share_preview` e retornam HTML com metadados Open Graph específicos. A imagem social é gerada em PNG de 1200 × 630 px com os assets reais do catálogo local.

## Dados

O catálogo em `dist/data/monsters.json` segue o modelo do projeto `SiegeTeamHelper`. Estratégias persistem somente os IDs internos dos monstros:

Cada monstro do catálogo declara `gameData.leaderSkill` como um objeto localizado ou `null` quando não possui Leader Skill. O objeto inclui atributo, valor, escopo, elemento, chave de ícone e descrição pronta para a interface. Em qualquer composição, o monstro do slot 1 é tratado como líder.

```json
{
  "schemaVersion": 10,
  "strategies": [
    {
      "defenseId": "defense-fingerprint-or-uuid",
      "attack": ["skogul", "chloe", "kahli"],
      "defense": ["conrad", "robo-r40", "*"],
      "attackAlternatives": [[], [], ["covenant"]],
      "defenseAlternatives": [[], [], []],
      "safety": "safe",
      "status": "proven",
      "sections": {
        "gamePlan": "Preparar o Skogul e eliminar a maior ameaça.",
        "videoUrl": "https://youtu.be/4i-BoXLldhc",
        "referenceImage": {
          "path": "assets/counter-references/fire-aragorn-racuni-gyomei-v3-original-assets.png",
          "alt": "Guia visual do counter",
          "width": 1536,
          "height": 1024,
          "version": 1
        },
        "idealStats": "Chloe deve abrir o time.",
        "builds": [
          {
            "monsterId": "skogul",
            "slot": 0,
            "isAlternative": false,
            "runes": "Vampire / Will",
            "hp": 30000,
            "def": 800
          }
        ],
        "turnOrder": "Chloe → Kahli → Skogul.",
        "targetPriority": "Eliminar primeiro quem remove buffs.",
        "thirdVariations": "Funciona com terceiros sem sustain pesado.",
        "risks": "Nunca usar contra strip consistente e anti-crítico.",
        "substitutions": "A Kahli pode variar por outro nuker.",
        "evidence": "Vitória confirmada em Siege."
      }
    }
  ]
}
```

O valor `"*"` representa a ausência do terceiro atacante ou qualquer terceiro monstro na defesa; as condições, exceções e instruções ficam organizadas no objeto `sections`. No Supabase, `defenseId` referencia `public.defenses`; as colunas legadas de defesa em `strategies` são mantidas sincronizadas para compatibilidade durante a transição.

## Sincronização do catálogo

O catálogo é gerado a partir da API pública do SWARFARM. `monsters` mantém somente unidades obtíveis e despertadas, incluindo segundas evoluções, para não poluir os seletores da aplicação. `lookupForms` preserva as demais formas nomeadas e elementais — como unidades não despertadas e monstros simples — para resolver integralmente IDs encontrados nos logs. As imagens usadas pela aplicação são baixadas para o próprio site, portanto ela não consulta serviços externos durante o uso.

```bash
npm run sync:monsters
```

O sincronizador preserva IDs internos existentes, adiciona novas unidades por `externalIds.com2us`, atualiza `lookupForms`, metadados e Leader Skills, evita duplicações e grava a data da sincronização em `metadata.synchronizedAt`.

Ele também detecta automaticamente equivalências entre collab e versão permanente. A ligação só é criada quando as duas unidades possuem o mesmo `skillGroupId`, elemento, estrelas, despertar, atributos base, skill-ups e Leader Skill; compartilhar apenas o grupo de skills não é suficiente. A versão permanente de Summoners War vira o ID canônico e os dois nomes, IDs e retratos continuam disponíveis para busca e exibição.
