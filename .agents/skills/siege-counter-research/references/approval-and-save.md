# Aprovação, Guia Visual e persistência

Execute este fluxo somente após aprovação inequívoca do preview vigente.

## 1. Revalidar o destino

- Consulte novamente a defesa e counters existentes para evitar duplicação ou sobrescrita acidental.
- Confirme o usuário autenticado e o nick/autoria exigidos pelo Supabase.
- Prefira reutilizar a defesa exata já cadastrada pelo mecanismo normal do aplicativo.
- Nunca altere seed data para simular autoria e nunca fabrique um owner.

### Caminho preferido de persistência

- Use primeiro o plugin/MCP oficial do Supabase para toda leitura direta e persistência. Liste ou consulte os projetos quando necessário e selecione o projeto exato por nome e `project_id`; nunca presuma o destino quando houver ambiguidade.
- Pelo MCP, releia `profiles`, `defenses` e `strategies` antes da mutação. Resolva o `owner_id` por um perfil existente e inequívoco; se houver zero ou mais de um perfil para o nick aprovado, pare e peça identificação.
- Para DML, use `execute_sql` e execute a mutação em transação. `apply_migration` é exclusivo para DDL versionado e nunca deve ser usado para cadastrar ou editar counters.
- Após a mutação, faça outra consulta pelo MCP e compare todos os campos aprovados com o registro persistido.
- Use o dashboard somente como fallback quando o plugin/MCP estiver indisponível, sem autenticação ou sem a capacidade necessária. Nesse caso, tente primeiro o navegador interno do Codex (`iab` / `@Browser`); se essa sessão não autenticar ou apresentar erro de login, use a sessão autenticada do Chrome e continue pelo SQL Editor ou Table Editor.
- Não use o formulário público do ARKHÆON Siege Teams para cadastrar campo por campo quando essa sessão autenticada estiver disponível.
- Execute a mutação em transação, reutilize a defesa exata existente e restrinja qualquer `update` ao ID do counter verificado. Nunca apague nem sobrescreva outro counter para evitar duplicação.
- Inclua `sections.referenceImage` no mesmo `insert` sempre que possível. Se o counter já tiver sido criado parcialmente, atualize somente esse registro em vez de criar outro.

Se não houver autenticação/autoria válida, pare antes da gravação. Ainda é permitido preparar os artefatos locais aprovados, mas relate que o banco não foi alterado.

## 2. Gerar o Guia Visual

Leia e siga integralmente `prompts/counter-reference-image.md` e as instruções vigentes do `AGENTS.md` do projeto.

Requisitos mínimos:

- composição determinística em HTML/CSS;
- canvas e captura exatamente `1536 × 1024 px`;
- PNGs originais do catálogo local, sem redesenho generativo;
- pares SW/collab com o mesmo `canonicalId` renderizados como um único retrato vertical 50%/50%, igual ao `.split-monster-portrait` da Web, com a versão canônica de SW à esquerda e a collab à direita; nunca use `OU`, dois retratos ou uma alternativa de banco para representar a mesma identidade;
- badges oficiais de elemento no canto superior direito de todos os retratos;
- imagens oficiais de Leader Skill no canto inferior esquerdo de cada possível líder, inclusive alternativas;
- badges legíveis e proporcionais, sem ocultar a área central do retrato ou o nome;
- somente um badge de elemento e um badge de Leader Skill sobre cada retrato dividido equivalente;
- somente escala, enquadramento e borda elemental nos retratos;
- nome e elemento sem retrato substituto quando o asset original não existir;
- dados de artefatos quando aprovados e existentes;
- somente os stats mínimos e artefatos funcionais aprovados; não reintroduza no Guia Visual os valores brutos que foram descartados durante a generalização;
- nenhum conteúdo inventado;
- HTML e PNG em `dist/assets/counter-references/`, com nomes correspondentes e descritivos.

Valide no DOM:

- largura e altura exatas do documento;
- ausência de overflow;
- todas as imagens carregadas;
- nenhum texto cortado.

Inspecione visualmente o PNG e confira defesa, ataque, alternativas reais, equivalências SW/collab, elementos, Leader Skills, ordem, stats, runas, artefatos, riscos e autoria. Se a correção exigir mudar dados do preview, pare e solicite nova aprovação.

## 3. Preparar metadados do asset

Inclua em `sections.referenceImage`:

- `path`: `assets/counter-references/<slug>.png`;
- `alt`: descrição objetiva do counter;
- `width`: `1536`;
- `height`: `1024`;
- `version`: inteiro, incrementado quando substituir uma referência já existente.

Não confunda a criação local do asset com publicação. O caminho pode depender de commit/deploy posterior para aparecer em produção.

## 4. Salvar o counter

- Use o plugin/MCP oficial do Supabase conforme o caminho preferido acima. Recorra ao dashboard autenticado somente como fallback do MCP e ao fluxo autenticado do aplicativo somente quando nenhum dos dois estiver disponível.
- Grave exatamente ataque, defesa, alternativas, classificação, builds e seções aprovados.
- Grave a build mínima aprovada. A build completa da fonte permanece como evidência e não deve substituir silenciosamente a recomendação simplificada.
- Para um counter novo desta pesquisa, confirme `safety: experimental` e `status: needs_testing` antes de gravar.
- Mantenha os textos dos campos abertos curtos, simples e diretos, como no preview aprovado.
- Omita campos não documentados em vez de preencher placeholders.
- Preserve dados existentes que não façam parte da edição aprovada.
- Anexe `sections.referenceImage` ao registro. Como o formulário visual pode não expor esse campo, faça a associação por um update autenticado e restrito ao registro recém-criado/editado, depois do fluxo normal de criação/resolução da defesa.
- Não integre código, não faça commit, push ou deploy.

## 5. Verificar após a gravação

Leia o registro novamente e valide:

- trio de ataque e alternativas;
- defesa resolvida e alternativas;
- `safety` e `status`;
- builds e artefatos;
- ausência dos stats incidentais que o preview decidiu omitir;
- todas as seções;
- autoria;
- metadados `referenceImage`;
- identificador do counter.

Considere o trabalho salvo somente se essa releitura confirmar os dados. Em caso de falha parcial, não afirme sucesso; preserve os artefatos locais e descreva exatamente o que ficou pendente.

## 6. Relatório final

Informe:

- ID/short ID do counter;
- defesa e ataque salvos;
- caminhos locais do HTML e PNG;
- resultado da verificação no banco;
- limitações ou lacunas remanescentes;
- que não houve commit nem deploy.
