// ============================================================
// LIGA DE CLÃS (CWL) — guerras, placar por rodada e classificação
//
// Durante a Liga, o endpoint normal /currentwar da Supercell responde
// "notInWar". As guerras da Liga ficam em outros dois endpoints:
//   /clans/{tag}/currentwar/leaguegroup   → grupo, clãs e rodadas
//   /clanwarleagues/wars/{warTag}         → cada guerra da rodada
//
// Este módulo junta tudo e devolve já pronto pro front-end.
// Uso no server.js:
//   const liga = require("./liga-guerras");
//   liga.registrarRotasLiga(app, { axios, apiBase: api_base });
// ============================================================

const fs = require("fs");
const path = require("path");

const CLAS_LIGA = {
    principal: "#GUPJU0L2",
    cla2: "#2LQY9RYV0",
    cla3: "#2JY8QGQC8",
    parceiro: "#2CYRC8VQL"     // TOP 1 BR: a liderança também monta a convocação deles
};

// Guerra em andamento muda a cada ataque, então o cache é curto.
// Guerra encerrada nunca mais muda — fica guardada até o servidor reiniciar.
const CACHE_MS = 3 * 60 * 1000;

let http = null;       // axios, injetado pelo server.js
let apiBase = null;

// Usados só pelos alertas (WhatsApp / push). Também vêm do server.js.
let prisma = null;
let enviarWhatsApp = null;
let enviarPush = null;

const HORAS_AVISO_FIM = 2;                    // avisa quando faltar isso ou menos
const MARCADOR_ALERTAS = 'liga_alertas_ativados';

const cacheLiga = new Map();              // cla -> { em, dados }

// ------------------------------------------------------------
// HISTÓRICO DA LIGA: a Supercell apaga a liga quando a temporada acaba,
// então cada vez que os dados são montados guardamos uma cópia por
// temporada e por clã. Fica num arquivo próprio, sem mexer no banco.
// ------------------------------------------------------------
const ARQUIVO_HISTORICO = path.join(__dirname, "liga-historico.json");

function carregarHistorico() {
    try {
        const d = JSON.parse(fs.readFileSync(ARQUIVO_HISTORICO, "utf8"));
        return d && typeof d === "object" ? d : {};
    } catch (err) {
        return {};
    }
}
let historicoLiga = carregarHistorico();

function salvarHistorico() {
    try {
        const tmp = `${ARQUIVO_HISTORICO}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(historicoLiga));
        fs.renameSync(tmp, ARQUIVO_HISTORICO);
    } catch (err) {
        console.error("[LIGA] Não foi possível salvar o histórico:", err.message);
    }
}

function arquivarLiga(dados) {
    if (!dados?.emLiga || !dados.temporada) return;
    const encerradas = (dados.rodadas || []).filter(r => r.estado === 'warEnded').length;
    if (!encerradas) return;   // nada pra guardar ainda

    const daTemporada = historicoLiga[dados.temporada] || (historicoLiga[dados.temporada] = {});
    const salvo = daTemporada[dados.cla];
    // Nunca troca uma cópia mais completa por uma menos completa
    if (salvo && salvo.rodadasEncerradas > encerradas) return;
    if (salvo && salvo.rodadasEncerradas === encerradas && salvo.estado === dados.estado) return;

    const { _guerraAtual, _guerras, ...publico } = dados;
    daTemporada[dados.cla] = { ...publico, rodadasEncerradas: encerradas, arquivadoEm: new Date().toISOString() };
    salvarHistorico();
    console.log(`[LIGA] Histórico ${dados.temporada} (${dados.cla}): ${encerradas} rodada(s) encerrada(s) guardadas.`);
}

// Chamado pelo cron do server.js: mantém o histórico em dia mesmo se ninguém abrir a página
async function atualizarHistoricoLiga() {
    for (const cla of Object.keys(CLAS_LIGA)) {
        try { await obterLiga(cla); }
        catch (err) { console.error(`[LIGA] Histórico ${cla}:`, err.response?.status || err.message); }
    }
}
const emAndamento = new Map();            // cla -> Promise (evita buscas duplicadas)
const cacheGuerras = new Map();           // warTag -> { em, guerra }

function cabecalhos() {
    return {
        'Authorization': `Bearer ${process.env.CLASH_API_KEY}`,
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    };
}

async function cocGet(caminho) {
    const resp = await http.get(`${apiBase}${caminho}`, { headers: cabecalhos() });
    return resp.data;
}

// Formato da Supercell: yyyyMMddTHHmmss.000Z — o new Date() puro não entende.
function parseDataCoC(str) {
    if (!str || str.length < 15) return null;
    const d = new Date(`${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)}T${str.slice(9, 11)}:${str.slice(11, 13)}:${str.slice(13, 15)}Z`);
    return isNaN(d) ? null : d;
}

async function buscarGuerraDaLiga(warTag) {
    const salvo = cacheGuerras.get(warTag);
    if (salvo && (salvo.guerra.state === 'warEnded' || Date.now() - salvo.em < CACHE_MS)) {
        return salvo.guerra;
    }
    const guerra = await cocGet(`/clanwarleagues/wars/${encodeURIComponent(warTag)}`);
    cacheGuerras.set(warTag, { em: Date.now(), guerra });
    return guerra;
}

function resultadoDe(nos, adversario) {
    if (nos.stars !== adversario.stars) return nos.stars > adversario.stars ? 'vitoria' : 'derrota';
    if (nos.destructionPercentage !== adversario.destructionPercentage) {
        return nos.destructionPercentage > adversario.destructionPercentage ? 'vitoria' : 'derrota';
    }
    return 'empate';
}

function resumoLado(lado) {
    return {
        tag: lado.tag,
        nome: lado.name,
        estrelas: lado.stars ?? 0,
        destruicao: +(lado.destructionPercentage ?? 0).toFixed(1),
        ataques: lado.attacks ?? 0
    };
}

// ------------------------------------------------------------
// RAIO-X: compara os dois times de uma rodada e resume como cada clã
// do grupo está atacando e defendendo. Usa só as guerras que já são
// buscadas para a classificação — nenhuma chamada extra à API.
// ------------------------------------------------------------
// CV19 (nov/2026) ganhou faixa própria; o resto vira "15 ou menos"
function distribuicaoCV(cvs) {
    const d = { cv19: 0, cv18: 0, cv17: 0, cv16: 0, cv15menos: 0 };
    for (const cv of cvs) {
        if (cv >= 19) d.cv19++;
        else if (cv === 18) d.cv18++;
        else if (cv === 17) d.cv17++;
        else if (cv === 16) d.cv16++;
        else d.cv15menos++;
    }
    return d;
}

function perfilDoTime(membros) {
    const ordem = [...(membros || [])].sort((a, b) => (a.mapPosition || 0) - (b.mapPosition || 0));
    const cvs = ordem.map(m => m.townhallLevel || 0);
    return {
        tamanho: cvs.length,
        cvMedio: cvs.length ? +(cvs.reduce((n, c) => n + c, 0) / cvs.length).toFixed(1) : 0,
        distribuicao: distribuicaoCV(cvs),
        cvs
    };
}

function novaEstat() {
    return { ataques: 0, triplas: 0, estrelas: 0, destruicao: 0, defesas: 0, triplasSofridas: 0, jogadores: new Map(), bases: new Map() };
}

function somarGuerra(estat, lado, outro) {
    const e = estat.get(lado.tag);
    if (!e) return;
    for (const m of lado.members || []) {
        for (const a of m.attacks || []) {
            e.ataques++;
            e.estrelas += a.stars || 0;
            e.destruicao += a.destructionPercentage || 0;
            if (a.stars === 3) e.triplas++;
            const j = e.jogadores.get(m.tag) || { nome: m.name, cv: m.townhallLevel, ataques: 0, triplas: 0, estrelas: 0 };
            j.nome = m.name; j.cv = m.townhallLevel;
            j.ataques++; j.estrelas += a.stars || 0; if (a.stars === 3) j.triplas++;
            e.jogadores.set(m.tag, j);
        }
    }
    // Defesa: quantas bases deste lado o outro lado derrubou com 3★
    const melhorPorBase = new Map();          // defenderTag -> mais estrelas que tomou nesta guerra
    for (const m of outro.members || []) {
        for (const a of m.attacks || []) {
            e.defesas++;
            if (a.stars === 3) e.triplasSofridas++;
            if (a.defenderTag) melhorPorBase.set(a.defenderTag, Math.max(melhorPorBase.get(a.defenderTag) ?? 0, a.stars || 0));
        }
    }
    // Bases duras: por jogador, quantas guerras foi atacado e se caiu com 3★
    for (const m of lado.members || []) {
        if (!melhorPorBase.has(m.tag)) continue;
        const estrelas = melhorPorBase.get(m.tag);
        const b = e.bases.get(m.tag) || { nome: m.name, cv: m.townhallLevel, defesas: 0, estrelasSofridas: 0, triplasSofridas: 0 };
        b.nome = m.name; b.cv = m.townhallLevel;
        b.defesas++; b.estrelasSofridas += estrelas; if (estrelas === 3) b.triplasSofridas++;
        e.bases.set(m.tag, b);
    }
}

// Bases do adversário que ninguém derrubou com 3★ nesta liga (as 3 que mais seguraram).
// Só entra quem está escalado na rodada; a posição é a do mapa desta guerra.
function basesDuras(lado, e) {
    if (!e) return [];
    const ordem = [...(lado.members || [])].sort((a, b) => (a.mapPosition || 0) - (b.mapPosition || 0));
    return ordem
        .map((m, i) => ({ posicao: i + 1, m, b: e.bases.get(m.tag) }))
        .filter(x => x.b && x.b.defesas > 0 && x.b.triplasSofridas === 0)
        .sort((x, y) => y.b.defesas - x.b.defesas || x.b.estrelasSofridas / x.b.defesas - y.b.estrelasSofridas / y.b.defesas || x.posicao - y.posicao)
        .slice(0, 3)
        .map(x => ({
            posicao: x.posicao, nome: x.m.name, cv: x.m.townhallLevel,
            defesas: x.b.defesas, mediaSofrida: +(x.b.estrelasSofridas / x.b.defesas).toFixed(1)
        }));
}

function resumoEstat(e) {
    if (!e) return null;
    const pct = (a, b) => (b ? Math.round(a / b * 100) : null);
    const destaques = [...e.jogadores.values()]
        .filter(j => j.ataques > 0)
        .sort((a, b) => b.triplas - a.triplas || b.estrelas - a.estrelas || b.cv - a.cv)
        .slice(0, 3)
        .map(j => ({ nome: j.nome, cv: j.cv, ataques: j.ataques, triplas: j.triplas }));
    return {
        ataques: e.ataques,
        taxaTripla: pct(e.triplas, e.ataques),
        mediaEstrelas: e.ataques ? +(e.estrelas / e.ataques).toFixed(2) : null,
        mediaDestruicao: e.ataques ? +(e.destruicao / e.ataques).toFixed(1) : null,
        defesas: e.defesas,
        taxaTriplaSofrida: pct(e.triplasSofridas, e.defesas),
        destaques
    };
}

function montarRaioX(nos, adversario, estat) {
    const a = perfilDoTime(nos.members), b = perfilDoTime(adversario.members);
    const espelho = [];
    let vantagemNos = 0, vantagemEles = 0;
    for (let i = 0; i < Math.max(a.cvs.length, b.cvs.length); i++) {
        const nosCv = a.cvs[i] ?? null, elesCv = b.cvs[i] ?? null;
        espelho.push({ posicao: i + 1, nos: nosCv, eles: elesCv });
        if (nosCv != null && elesCv != null) {
            if (nosCv > elesCv) vantagemNos++;
            else if (elesCv > nosCv) vantagemEles++;
        }
    }
    const { cvs: _a, ...nosResumo } = a;
    const { cvs: _b, ...elesResumo } = b;
    return {
        nos: nosResumo,
        eles: elesResumo,
        espelho,
        vantagemNos,
        vantagemEles,
        adversarioNaLiga: resumoEstat(estat.get(adversario.tag)),
        basesDuras: basesDuras(adversario, estat.get(adversario.tag)),
        nosNaLiga: resumoEstat(estat.get(nos.tag))
    };
}

// ------------------------------------------------------------
// Monta tudo de um clã: rodadas, guerra atual, classificação do
// grupo e desempenho individual.
// ------------------------------------------------------------
async function montarLiga(cla) {
    const tag = CLAS_LIGA[cla];

    let grupo;
    try {
        grupo = await cocGet(`/clans/${encodeURIComponent(tag)}/currentwar/leaguegroup`);
    } catch (err) {
        // 404 = o clã não está em Liga neste momento
        if (err.response?.status === 404) return { emLiga: false, cla };
        // 403 = histórico de guerra do clã está privado no jogo
        if (err.response?.status === 403) return { emLiga: false, cla, privado: true };
        throw err;
    }

    if (!grupo || !Array.isArray(grupo.rounds) || grupo.state === 'notInWar') {
        return { emLiga: false, cla };
    }

    // Tabela do grupo (todos os clãs começam zerados)
    const tabela = new Map();
    for (const c of grupo.clans || []) {
        tabela.set(c.tag, {
            tag: c.tag, nome: c.name, estrelas: 0, destruicaoTotal: 0,
            guerras: 0, vitorias: 0, derrotas: 0, empates: 0, nosso: c.tag === tag
        });
    }

    const estat = new Map((grupo.clans || []).map(c => [c.tag, novaEstat()]));
    const rodadas = [];
    const jogadores = new Map();
    const guerrasNossas = [];   // guerras completas do nosso clã, já normalizadas

    for (let i = 0; i < grupo.rounds.length; i++) {
        const tags = (grupo.rounds[i].warTags || []).filter(t => t && t !== '#0');
        const numero = i + 1;

        if (tags.length === 0) {
            rodadas.push({ rodada: numero, estado: 'aguardando' });
            continue;
        }

        const guerras = await Promise.all(tags.map(t => buscarGuerraDaLiga(t).catch(() => null)));
        let achouNossa = false;

        for (let k = 0; k < guerras.length; k++) {
            const g = guerras[k];
            if (!g || !g.clan || !g.opponent) continue;

            // --- Classificação do grupo ---
            if (g.state === 'inWar' || g.state === 'warEnded') {
                const pares = [[g.clan, g.opponent], [g.opponent, g.clan]];
                for (const [lado, outro] of pares) {
                    const linha = tabela.get(lado.tag);
                    if (!linha) continue;
                    linha.estrelas += lado.stars ?? 0;
                    linha.destruicaoTotal += (lado.destructionPercentage ?? 0) * (g.teamSize || 15);
                    somarGuerra(estat, lado, outro);
                    if (g.state === 'warEnded') {
                        linha.guerras += 1;
                        const r = resultadoDe(lado, outro);
                        if (r === 'vitoria') { linha.vitorias += 1; linha.estrelas += 10; } // bônus de vitória
                        else if (r === 'derrota') linha.derrotas += 1;
                        else linha.empates += 1;
                    }
                }
            }

            // --- É a nossa guerra nesta rodada? ---
            const somosClan = g.clan.tag === tag;
            const somosOpponent = g.opponent.tag === tag;
            if (!somosClan && !somosOpponent) continue;
            achouNossa = true;

            const nos = somosClan ? g.clan : g.opponent;
            const adversario = somosClan ? g.opponent : g.clan;
            const membros = nos.members || [];

            const rodada = {
                rodada: numero,
                estado: g.state,                    // preparation | inWar | warEnded
                inicio: g.startTime,
                fim: g.endTime,
                tamanho: g.teamSize,
                nos: resumoLado(nos),
                adversario: resumoLado(adversario),
                resultado: g.state === 'warEnded' ? resultadoDe(nos, adversario) : null,
                pendentes: g.state === 'inWar'
                    ? membros.filter(m => !m.attacks || m.attacks.length === 0).map(m => ({ tag: m.tag, nome: m.name }))
                    : []
            };
            rodada._lados = { nos, adversario };   // raio-x é montado no fim, com o grupo todo somado
            rodadas.push(rodada);

            // Guerra no mesmo formato da guerra normal (pro card da home)
            guerrasNossas.push({
                ...g,
                clan: nos,
                opponent: adversario,
                attacksPerMember: 1,
                warTag: tags[k],
                liga: { cla, rodada: numero, totalRodadas: grupo.rounds.length }
            });

            // --- Desempenho individual (só guerras que já começaram) ---
            if (g.state === 'inWar' || g.state === 'warEnded') {
                // Mais estrelas que cada base nossa tomou nesta guerra
                const sofridas = new Map();
                for (const a of (adversario.members || []).flatMap(x => x.attacks || [])) {
                    if (a.defenderTag) sofridas.set(a.defenderTag, Math.max(sofridas.get(a.defenderTag) ?? 0, a.stars || 0));
                }
                for (const m of membros) {
                    let j = jogadores.get(m.tag);
                    if (!j) {
                        j = { tag: m.tag, nome: m.name, cv: m.townhallLevel, guerras: 0, ataques: 0, estrelas: 0, triplas: 0, destruicaoTotal: 0, faltas: 0, defesas: 0, estrelasSofridas: 0, triplasSofridas: 0 };
                        jogadores.set(m.tag, j);
                    }
                    j.nome = m.name;
                    j.cv = m.townhallLevel;
                    j.guerras += 1;
                    const ataque = (m.attacks || [])[0];
                    if (ataque) {
                        j.ataques += 1;
                        j.estrelas += ataque.stars;
                        if (ataque.stars === 3) j.triplas += 1;
                        j.destruicaoTotal += ataque.destructionPercentage;
                    } else if (g.state === 'warEnded') {
                        j.faltas += 1;
                    }
                    if (sofridas.has(m.tag)) {
                        const est = sofridas.get(m.tag);
                        j.defesas += 1;
                        j.estrelasSofridas += est;
                        if (est === 3) j.triplasSofridas += 1;
                    }
                }
            }
        }

        if (!achouNossa) rodadas.push({ rodada: numero, estado: 'aguardando' });
    }

    const classificacao = [...tabela.values()]
        .sort((a, b) => b.estrelas - a.estrelas || b.destruicaoTotal - a.destruicaoTotal)
        .map((c, i) => ({
            posicao: i + 1, tag: c.tag, nome: c.nome, estrelas: c.estrelas,
            destruicao: Math.round(c.destruicaoTotal),
            guerras: c.guerras, vitorias: c.vitorias, derrotas: c.derrotas, empates: c.empates,
            nosso: c.nosso
        }));

    const listaJogadores = [...jogadores.values()]
        .map(j => ({
            tag: j.tag, nome: j.nome, cv: j.cv, guerras: j.guerras, ataques: j.ataques,
            estrelas: j.estrelas, triplas: j.triplas, faltas: j.faltas,
            destruicao: j.ataques > 0 ? +(j.destruicaoTotal / j.ataques).toFixed(1) : 0,
            // Defesa: guerras em que a base foi atacada e a média de estrelas que tomou (menor = melhor)
            defesas: j.defesas,
            triplasSofridas: j.triplasSofridas,
            mediaSofrida: j.defesas > 0 ? +(j.estrelasSofridas / j.defesas).toFixed(1) : null
        }))
        .sort((a, b) => b.estrelas - a.estrelas || b.destruicao - a.destruicao || a.faltas - b.faltas);

    // Guerra "atual": a que está valendo agora; senão a próxima; senão a última encerrada.
    const atual =
        guerrasNossas.find(g => g.state === 'inWar') ||
        guerrasNossas.find(g => g.state === 'preparation') ||
        [...guerrasNossas].reverse().find(g => g.state === 'warEnded') ||
        null;

    const nossoClan = (grupo.clans || []).find(c => c.tag === tag);

    for (const r of rodadas) {
        if (!r._lados) continue;
        r.raioX = montarRaioX(r._lados.nos, r._lados.adversario, estat);
        delete r._lados;
    }

    const posicaoPorTag = new Map(classificacao.map(c => [c.tag, c.posicao]));
    const grupoRaioX = (grupo.clans || []).map(c => {
        const cvs = (c.members || []).map(m => m.townHallLevel || m.townhallLevel || 0);
        const e = resumoEstat(estat.get(c.tag));
        return {
            tag: c.tag,
            nome: c.name,
            nosso: c.tag === tag,
            posicao: posicaoPorTag.get(c.tag) ?? null,
            elenco: {
                tamanho: cvs.length,
                cvMedio: cvs.length ? +(cvs.reduce((n, x) => n + x, 0) / cvs.length).toFixed(1) : 0,
                ...distribuicaoCV(cvs)
            },
            taxaTripla: e?.taxaTripla ?? null,
            mediaEstrelas: e?.mediaEstrelas ?? null,
            taxaTriplaSofrida: e?.taxaTriplaSofrida ?? null
        };
    }).sort((a, b) => (a.posicao ?? 99) - (b.posicao ?? 99));

    return {
        emLiga: true,
        cla,
        temporada: grupo.season,
        estado: grupo.state,
        clan: { tag, nome: nossoClan?.name || null },
        totalRodadas: grupo.rounds.length,
        rodadaAtual: atual?.liga?.rodada ?? null,
        rodadas,
        classificacao,
        grupoRaioX,
        jogadores: listaJogadores,
        atualizadoEm: new Date().toISOString(),
        // Uso interno — removidos da resposta pública:
        _guerraAtual: atual,        // rota /guerra-atual
        _guerras: guerrasNossas     // alertas de WhatsApp
    };
}

async function obterLiga(cla) {
    const salvo = cacheLiga.get(cla);
    if (salvo && Date.now() - salvo.em < CACHE_MS) return salvo.dados;

    // Se já tem uma busca rodando pra esse clã, espera ela em vez de disparar outra
    if (emAndamento.has(cla)) return emAndamento.get(cla);

    const promessa = montarLiga(cla)
        .then(dados => {
            cacheLiga.set(cla, { em: Date.now(), dados });
            try { arquivarLiga(dados); } catch (err) { console.error("[LIGA] Arquivo:", err.message); }
            return dados;
        })
        .finally(() => emAndamento.delete(cla));

    emAndamento.set(cla, promessa);
    return promessa;
}

// Guerra atual da Liga no MESMO formato do /currentwar normal.
// Devolve null se o clã não está em Liga. Nunca lança erro.
async function buscarGuerraAtualDaLiga(cla = 'principal') {
    try {
        const liga = await obterLiga(cla);
        return liga.emLiga ? (liga._guerraAtual || null) : null;
    } catch (err) {
        console.error("[LIGA] Falha ao buscar guerra atual da liga:", err.response?.status || err.message);
        return null;
    }
}

// ------------------------------------------------------------
// ALERTAS DA LIGA NO WHATSAPP (todos vão pro grupo do Clash City BR)
//   1. Rodada valendo: 1 mensagem por dia e por clã, com o resultado da
//      rodada que acabou + a rodada que começou (adversário e força dos times)
//   2. Bagre: ataque com 0 ou 1 estrela
//   3. Fim de rodada: faltando 2h ou menos, placar + quem não atacou
//   4. Liga encerrada: posição final no grupo, depois da última rodada
//
// Cada alerta é gravado no banco antes de ser enviado, então nunca
// sai repetido — nem se o servidor reiniciar no meio da guerra.
// Com simular=true não grava nem envia nada: só devolve o que faria.
// ------------------------------------------------------------

// Quais clãs mandam aviso. bagre=false desliga o aviso de bagre (0 ou 1 estrela) daquele clã.
const ALERTAS_POR_CLA = {
    principal: { bagre: true },
    cla2: { bagre: true },
    cla3: { bagre: true },
    parceiro: { bagre: true }
};
const URL_LIGA = 'https://clashcitybr.github.io/liga/';
const HORAS_MAX_RODADA = 3;     // rodada que começou há mais que isso: notícia velha, não manda
const HORAS_MAX_ENCERRADA = 6;

async function jaRegistrado(modelo, idAtaque) {
    return !!(await modelo.findUnique({ where: { idAtaque } }));
}

// Devolve true se gravou agora (ou seja: ainda não tinha sido anunciado)
async function registrarSeNovo(modelo, idAtaque) {
    if (await jaRegistrado(modelo, idAtaque)) return false;
    try {
        await modelo.create({ data: { idAtaque } });
        return true;
    } catch (err) {
        return false;   // outra varredura gravou primeiro
    }
}

function horaBrasilia(data) {
    if (!data || isNaN(data)) return null;
    const fuso = { timeZone: 'America/Sao_Paulo' };
    const dia = d => d.toLocaleDateString('pt-BR', fuso);
    const hora = data.toLocaleTimeString('pt-BR', { ...fuso, hour: '2-digit', minute: '2-digit' });
    const agora = new Date();
    if (dia(data) === dia(agora)) return `hoje às ${hora}`;
    if (dia(data) === dia(new Date(agora.getTime() + 864e5))) return `amanhã às ${hora}`;
    return `${dia(data).slice(0, 5)} às ${hora}`;
}

function cvsDoTime(membros) {
    const porCV = {};
    for (const m of membros || []) porCV[m.townhallLevel] = (porCV[m.townhallLevel] || 0) + 1;
    return Object.keys(porCV).map(Number).sort((a, b) => b - a).map(cv => `CV${cv} ×${porCV[cv]}`).join(' · ');
}

const pct = v => `${(v || 0).toFixed(1).replace('.', ',')}%`;

function linhaResultado(g) {
    const r = resultadoDe(g.clan, g.opponent);
    const rotulo = { vitoria: '🏆 *VITÓRIA*', derrota: '💀 *DERROTA*', empate: '🤝 *EMPATE*' }[r];
    return `Rodada ${g.liga.rodada}: ${rotulo} *${g.clan.stars || 0}★* (${pct(g.clan.destructionPercentage)}) x *${g.opponent.stars || 0}★* (${pct(g.opponent.destructionPercentage)}) ${g.opponent.name}`;
}

function linhaPosicao(liga, final = false) {
    const nosso = (liga.classificacao || []).find(c => c.nosso);
    if (!nosso) return null;
    const total = (liga.classificacao || []).length;
    return final
        ? `🏅 *Posição final: ${nosso.posicao}º de ${total}* (${nosso.estrelas}★)`
        : `🏅 Estamos em *${nosso.posicao}º de ${total}* no grupo (${nosso.estrelas}★)`;
}

function textoPlacarLiga(g) {
    const n = g.clan.stars || 0, e = g.opponent.stars || 0;
    let s;
    if (n !== e) s = n > e ? 'estamos ganhando' : 'estamos perdendo';
    else {
        const dn = g.clan.destructionPercentage || 0, de = g.opponent.destructionPercentage || 0;
        s = dn === de ? 'empatado' : (dn > de ? 'ganhando na destruição' : 'perdendo na destruição');
    }
    return `📊 Placar agora: *${n}★* x *${e}★* (${s})`;
}

function montarMsgRodada(liga, g, anterior) {
    const nome = liga.clan?.nome || g.clan.name;
    const eles = g.opponent;
    let msg = `⚔️ *LIGA · ${nome}* ⚔️\n\n`;
    if (anterior) msg += `${linhaResultado(anterior)}\n`;
    const pos = linhaPosicao(liga);
    if (anterior && pos) msg += `${pos}\n`;
    if (anterior) msg += `\n`;

    msg += `🔥 *Rodada ${g.liga.rodada} de ${g.liga.totalRodadas} valendo!*\n`;
    msg += `🆚 *${eles.name}*${eles.clanLevel ? ` (nível ${eles.clanLevel})` : ''}\n`;
    msg += `📏 ${g.teamSize} x ${g.teamSize} · 1 ataque por membro\n`;
    const fim = horaBrasilia(parseDataCoC(g.endTime));
    if (fim) msg += `⏰ Termina ${fim} (horário de Brasília)\n`;

    const nos = cvsDoTime(g.clan.members), deles = cvsDoTime(eles.members);
    if (nos || deles) {
        msg += `\n🛡️ *Força dos times*\n`;
        if (nos) msg += `Nós:  ${nos}\n`;
        if (deles) msg += `Eles: ${deles}\n`;
    }
    msg += `\n🌐 ${URL_LIGA}`;
    return msg;
}

function montarMsgLigaEncerrada(liga, ultima) {
    const nome = liga.clan?.nome || ultima.clan.name;
    let msg = `🏁 *LIGA ENCERRADA · ${nome}* 🏁\n\n`;
    msg += `${linhaResultado(ultima)}\n\n`;
    const pos = linhaPosicao(liga, true);
    if (pos) msg += `${pos}\n`;
    const nosso = (liga.classificacao || []).find(c => c.nosso);
    if (nosso) {
        const partes = [`${nosso.vitorias} ${nosso.vitorias === 1 ? 'vitória' : 'vitórias'}`];
        if (nosso.empates) partes.push(`${nosso.empates} ${nosso.empates === 1 ? 'empate' : 'empates'}`);
        partes.push(`${nosso.derrotas} ${nosso.derrotas === 1 ? 'derrota' : 'derrotas'}`);
        msg += `📈 ${partes.join(' · ')}\n`;
    }
    const top = (liga.jogadores || []).filter(j => j.estrelas > 0).slice(0, 3);
    if (top.length) msg += `⭐ *Mais estrelas:* ${top.map(j => `${j.nome} (${j.estrelas}★)`).join(', ')}\n`;
    const faltas = (liga.jogadores || []).filter(j => j.faltas > 0).sort((a, b) => b.faltas - a.faltas);
    if (faltas.length) msg += `😴 *Deixaram de atacar:* ${faltas.map(j => `${j.nome} (${j.faltas})`).join(', ')}\n`;
    msg += `\n🌐 ${URL_LIGA}`;
    return msg;
}

// Grava e envia (ou, simulando, só conta). Devolve true se enviou/enviaria.
async function anunciar(modelo, id, montar, { simular, silencioso }) {
    if (simular) return !(await jaRegistrado(modelo, id)) && !silencioso;
    if (!(await registrarSeNovo(modelo, id))) return false;
    if (silencioso) return false;
    await enviarWhatsApp(montar());
    return true;
}

async function alertasDoCla(cla, opcoesCla, { simular }) {
    const resumo = { cla, emLiga: false, primeiraVez: false, rodada: null, bagres: [], avisoFim: null, encerrada: false };
    const liga = await obterLiga(cla);
    if (!liga.emLiga) return resumo;
    resumo.emLiga = true;

    // Primeira varredura de cada clã: o que JÁ aconteceu só é marcado como
    // visto, sem mandar mensagem (senão chegariam vários avisos atrasados).
    // O principal mantém o marcador antigo, que já está gravado.
    const marcador = cla === 'principal' ? MARCADOR_ALERTAS : `${MARCADOR_ALERTAS}_${cla}`;
    const primeiraVez = !(await jaRegistrado(prisma.ataqueAnunciado, marcador));
    resumo.primeiraVez = primeiraVez;

    const agora = new Date();
    const guerras = liga._guerras || [];
    const nome = liga.clan?.nome || cla;

    for (const g of guerras) {
        const fim = parseDataCoC(g.endTime);
        const inicio = parseDataCoC(g.startTime);
        const rodada = g.liga.rodada;
        const membros = g.clan.members || [];

        // ---------- 1. RODADA VALENDO (com o resultado da anterior) ----------
        if (g.state === 'inWar') {
            const anterior = guerras.find(x => x.liga.rodada === rodada - 1) || null;
            // A Supercell às vezes demora uns minutos pra fechar a rodada anterior: espera a próxima varredura
            const esperando = anterior && anterior.state !== 'warEnded' && inicio && (agora - inicio) < 60 * 60 * 1000;
            if (!esperando) {
                const velha = primeiraVez || !inicio || (agora - inicio) > HORAS_MAX_RODADA * 36e5;
                const ok = await anunciar(prisma.ataqueAnunciado, `rodada_liga_${g.warTag}`,
                    () => montarMsgRodada(liga, g, anterior?.state === 'warEnded' ? anterior : null),
                    { simular, silencioso: velha });
                if (ok) resumo.rodada = rodada;
            }
        }

        const acabouAgoraPouco = g.state === 'warEnded' && fim && (agora - fim) < 30 * 60 * 1000;
        if (g.state !== 'inWar' && !acabouAgoraPouco) continue;

        // ---------- 2. BAGRE ----------
        if (opcoesCla.bagre) {
            for (const m of membros) {
                const ataque = (m.attacks || [])[0];
                if (!ataque || ataque.stars > 1) continue;
                const estrelasTxt = ataque.stars === 1 ? '1 estrela' : '0 estrelas';
                const ok = await anunciar(prisma.ataqueBagreAnunciado, `bagre_liga_${g.warTag}_${m.tag}`, () => {
                    let msg = `🚨 *BAGRE DETECTADO NA LIGA!* 🚨\n\n`;
                    msg += `*${m.name}* acabou de atacar com o celular na bunda e fez *${estrelasTxt}* na rodada ${rodada} da Liga`;
                    msg += cla === 'principal' ? `!\n` : ` pelo *${nome}*!\n`;
                    msg += `_(${Number(ataque.destructionPercentage).toFixed(0)}% de destruição)_ 💀😂`;
                    return msg;
                }, { simular, silencioso: primeiraVez });
                if (ok) resumo.bagres.push({ nome: m.name, estrelas: ataque.stars, rodada });
            }
        }

        // ---------- 3. FIM DE RODADA ----------
        if (g.state !== 'inWar' || !fim) continue;
        const horas = (fim - agora) / 36e5;
        if (horas <= 0 || horas > HORAS_AVISO_FIM) continue;
        const pendentes = membros.filter(m => !m.attacks || m.attacks.length === 0);
        if (pendentes.length === 0) continue;

        const ok = await anunciar(prisma.ataqueAnunciado, `aviso_fim_liga_${g.warTag}`, () => {
            let msg = `⚠️ *AVISO DE LIGA URGEEEENTE* ⚠️\n`;
            if (cla !== 'principal') msg += `*${nome}*\n`;
            msg += `Faltam menos de *${HORAS_AVISO_FIM} horas* para acabar a rodada ${rodada} da Liga contra *${g.opponent.name}*!\n`;
            msg += `${textoPlacarLiga(g)}\n\n`;
            msg += `Os seguintes membros ainda não atacaram:\n\n`;
            pendentes.forEach(m => { msg += `• *${m.name}*\n`; });
            msg += `\nNa Liga é só 1 ataque. Não prejudique o clã seu Bagre! 🏰⚔️`;
            return msg;
        }, { simular, silencioso: false });

        if (ok) {
            resumo.avisoFim = { rodada, adversario: g.opponent.name, horasRestantes: +horas.toFixed(2), pendentes: pendentes.map(m => m.name) };
            if (!simular && enviarPush && cla === 'principal') {
                await enviarPush(
                    '⚠️ Ataques pendentes na Liga!',
                    `Faltam menos de ${HORAS_AVISO_FIM}h! ${pendentes.map(m => m.name).join(', ')} ainda não atacaram.`
                );
            }
        }
    }

    // ---------- 4. LIGA ENCERRADA ----------
    const ultima = guerras.find(x => x.liga.rodada === liga.totalRodadas);
    if (ultima && ultima.state === 'warEnded') {
        const fim = parseDataCoC(ultima.endTime);
        const velha = primeiraVez || !fim || (agora - fim) > HORAS_MAX_ENCERRADA * 36e5;
        resumo.encerrada = await anunciar(prisma.ataqueAnunciado, `liga_encerrada_${liga.temporada}_${cla}`,
            () => montarMsgLigaEncerrada(liga, ultima), { simular, silencioso: velha });
    }

    if (primeiraVez && !simular) await registrarSeNovo(prisma.ataqueAnunciado, marcador);
    return resumo;
}

async function sincronizarAlertasDaLiga({ simular = false } = {}) {
    const resumo = { emLiga: false, simulacao: simular, clas: [], bagres: [], avisosFim: [], rodadas: [], encerradas: [] };
    if (!prisma) return resumo;

    for (const [cla, opcoesCla] of Object.entries(ALERTAS_POR_CLA)) {
        try {
            const r = await alertasDoCla(cla, opcoesCla, { simular });
            resumo.clas.push(r);
            if (!r.emLiga) continue;
            resumo.emLiga = true;
            resumo.bagres.push(...r.bagres.map(b => ({ ...b, cla })));
            if (r.avisoFim) resumo.avisosFim.push({ ...r.avisoFim, cla });
            if (r.rodada) resumo.rodadas.push({ cla, rodada: r.rodada });
            if (r.encerrada) resumo.encerradas.push(cla);
        } catch (err) {
            console.error(`[LIGA] Alertas do ${cla}:`, err.response?.status || err.message);
        }
    }
    return resumo;
}

// ------------------------------------------------------------
// FICHA DE CONVOCAÇÃO (só painel admin)
//   guerra: 'in' | 'out' — a bandeirinha de guerra do perfil no jogo
//   ligas:  soma das ligas guardadas no histórico + a liga em andamento
// ------------------------------------------------------------
const CACHE_PREF_MS = 6 * 60 * 60 * 1000;
const cachePreferencia = new Map();       // tag -> { em, guerra }

async function preferenciaDeGuerra(tag) {
    const salvo = cachePreferencia.get(tag);
    if (salvo && Date.now() - salvo.em < CACHE_PREF_MS) return salvo.guerra;
    try {
        const p = await cocGet(`/players/${encodeURIComponent(tag)}`);
        const guerra = p.warPreference === 'in' || p.warPreference === 'out' ? p.warPreference : null;
        cachePreferencia.set(tag, { em: Date.now(), guerra });
        return guerra;
    } catch (err) {
        return salvo?.guerra ?? null;
    }
}

function resumoLigasDoJogador(tag) {
    const r = { temporadas: 0, ataques: 0, estrelas: 0, triplas: 0, comTriplas: 0, faltas: 0 };
    const vistas = new Set();
    const somar = (temporada, j) => {
        if (!j) return;
        const chave = `${temporada}`;
        if (!vistas.has(chave)) { vistas.add(chave); r.temporadas++; }
        r.ataques += j.ataques || 0;
        r.estrelas += j.estrelas || 0;
        r.faltas += j.faltas || 0;
        // Ligas guardadas antes da ficha não têm triplas: a % usa só as que têm
        if (typeof j.triplas === 'number') { r.triplas += j.triplas; r.comTriplas += j.ataques || 0; }
    };
    const aoVivo = new Set();
    for (const { dados } of cacheLiga.values()) {
        if (!dados?.emLiga) continue;
        aoVivo.add(`${dados.temporada}|${dados.cla}`);
        somar(dados.temporada, (dados.jogadores || []).find(j => j.tag === tag));
    }
    for (const temporada of Object.keys(historicoLiga)) {
        for (const [cla, d] of Object.entries(historicoLiga[temporada])) {
            if (aoVivo.has(`${temporada}|${cla}`)) continue;   // já contou a versão ao vivo
            somar(temporada, (d.jogadores || []).find(j => j.tag === tag));
        }
    }
    if (!r.temporadas) return null;
    return {
        temporadas: r.temporadas,
        ataques: r.ataques,
        faltas: r.faltas,
        mediaEstrelas: r.ataques ? +(r.estrelas / r.ataques).toFixed(1) : null,
        taxaTripla: r.comTriplas ? Math.round(r.triplas / r.comTriplas * 100) : null
    };
}

async function montarFicha(tags) {
    const lista = [...new Set(tags.map(t => String(t || '').trim().toUpperCase()).filter(t => /^#[0-9A-Z]{3,15}$/.test(t)))].slice(0, 250);
    const ficha = {};
    // Poucos pedidos de cada vez pra não estourar o limite da API
    for (let i = 0; i < lista.length; i += 10) {
        await Promise.all(lista.slice(i, i + 10).map(async tag => {
            ficha[tag] = { guerra: await preferenciaDeGuerra(tag), ligas: resumoLigasDoJogador(tag) };
        }));
    }
    return ficha;
}

function registrarRotasLiga(app, opcoes) {
    http = opcoes.axios;
    apiBase = opcoes.apiBase;
    prisma = opcoes.prisma || null;
    enviarWhatsApp = opcoes.enviarMensagemWhatsApp || (async () => { });
    enviarPush = opcoes.enviarNotificacaoPush || null;

    // POST /liga/sincronizar-alertas          → roda a varredura de alertas agora
    // POST /liga/sincronizar-alertas?simular=1 → só mostra o que seria enviado
    if (opcoes.autenticarAdmin) {
        app.post("/liga/sincronizar-alertas", opcoes.autenticarAdmin, async (req, res) => {
            try {
                Object.keys(ALERTAS_POR_CLA).forEach(c => cacheLiga.delete(c));   // força buscar dados novos
                const resumo = await sincronizarAlertasDaLiga({ simular: req.query.simular === '1' });
                return res.status(200).json(resumo);
            } catch (err) {
                console.error("[LIGA] Erro nos alertas:", err.response?.status, err.message);
                return res.status(500).json({ erro: "Falha ao sincronizar alertas da liga.", detalhe: err.message });
            }
        });
    }

    // POST /liga/ficha { tags: [...] } → ficha de convocação (painel admin)
    if (opcoes.autenticarAdmin) {
        app.post("/liga/ficha", opcoes.autenticarAdmin, async (req, res) => {
            try {
                const tags = Array.isArray(req.body?.tags) ? req.body.tags : [];
                return res.status(200).json(await montarFicha(tags));
            } catch (err) {
                console.error("[LIGA] Ficha:", err.message);
                return res.status(500).json({ erro: "Falha ao montar a ficha de convocação." });
            }
        });
    }

    // GET /liga/historico → temporadas guardadas (resumo por clã)
    app.get("/liga/historico", (req, res) => {
        const lista = Object.keys(historicoLiga).sort().reverse().map(temporada => ({
            temporada,
            clas: Object.entries(historicoLiga[temporada]).map(([cla, d]) => {
                const nosso = (d.classificacao || []).find(c => c.nosso) || d.resumoTemporada || {};
                return {
                    cla, nome: d.clan?.nome || null, estado: d.estado,
                    rodadasEncerradas: d.rodadasEncerradas, totalRodadas: d.totalRodadas,
                    posicao: nosso.posicao ?? null, vitorias: nosso.vitorias ?? 0,
                    empates: nosso.empates ?? 0, derrotas: nosso.derrotas ?? 0
                };
            })
        }));
        return res.status(200).json(lista);
    });

    // GET /liga/historico/2026-11/principal → a temporada completa daquele clã
    app.get("/liga/historico/:temporada/:cla", (req, res) => {
        const d = historicoLiga[req.params.temporada]?.[req.params.cla];
        if (!d) return res.status(404).json({ erro: "Temporada não encontrada." });
        return res.status(200).json(d);
    });

    // GET /liga/jogador/:tag → desempenho do jogador em cada liga guardada (perfil)
    app.get("/liga/jogador/:tag", (req, res) => {
        let tag = String(req.params.tag || "").trim().toUpperCase();
        if (!tag.startsWith("#")) tag = `#${tag}`;
        const lista = [];
        for (const temporada of Object.keys(historicoLiga).sort().reverse()) {
            for (const [cla, d] of Object.entries(historicoLiga[temporada])) {
                const i = (d.jogadores || []).findIndex(j => j.tag === tag);
                if (i < 0) continue;
                const nosso = (d.classificacao || []).find(c => c.nosso);
                lista.push({
                    temporada, cla, nomeCla: d.clan?.nome || null, estado: d.estado,
                    posicaoNoCla: i + 1, jogadoresNoCla: d.jogadores.length,
                    posicaoDoCla: nosso?.posicao ?? null,
                    ...d.jogadores[i]
                });
            }
        }
        return res.status(200).json(lista);
    });

    // GET /liga/guerras/principal | cla2 | cla3
    app.get("/liga/guerras/:cla", async (req, res) => {
        const { cla } = req.params;
        if (!CLAS_LIGA[cla]) return res.status(400).json({ erro: "Clã inválido. Use principal, cla2 ou cla3." });

        try {
            const { _guerraAtual, _guerras, ...publico } = await obterLiga(cla);
            return res.status(200).json(publico);
        } catch (err) {
            console.error("[LIGA] Erro:", err.response?.status, err.response?.data?.reason || err.message);
            return res.status(500).json({ erro: "Falha ao buscar dados da liga." });
        }
    });
}

module.exports = {
    registrarRotasLiga, buscarGuerraAtualDaLiga, sincronizarAlertasDaLiga, atualizarHistoricoLiga, parseDataCoC, CLAS_LIGA,
    // Funções puras exportadas só para os testes (test/liga.test.js)
    resultadoDe, resumoLado, distribuicaoCV, perfilDoTime, novaEstat, somarGuerra, resumoEstat, montarRaioX
};
