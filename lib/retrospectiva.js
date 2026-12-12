// ============================================================
// RETROSPECTIVA DO MÊS
// Quando o mês fecha, junta numa resposta só:
//   - pódio (top 3 do ranking arquivado, mesmo critério do site)
//   - quem mais fez 3 estrelas no mês
//   - Muralha do Mês (quem mais segurou defesas, regra de lib/defesas.js)
//   - melhor sequência de ataques seguidos com 3 estrelas dentro do mês
//   - números do mês (guerras, vitórias, ataques, taxa de 3★)
// E monta a única mensagem do mês para o grupo do WhatsApp.
//
// Funções puras: o server.js busca os dados (banco, defesas.json,
// guerras-detalhe.json) e passa para cá. Testes em test/retrospectiva.test.js.
// ============================================================
const { ordenarRanking } = require("./ranking");
const { rankingDefesasDoMes } = require("./defesas");

const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// "2026-11" -> { ano: "2026", mes: "11", prefixoGuerra: "202611" }
// Aceita também o mês dos dados de exemplo ("exemplo-2026-11"): aí as
// guerras de exemplo começam com "exemplo-202611".
function lerMes(mes) {
    const m = String(mes || "").match(/^(.*?)(\d{4})-(\d{2})$/);
    if (!m || +m[3] < 1 || +m[3] > 12) return null;
    return { prefixo: m[1], ano: m[2], mes: m[3], prefixoGuerra: `${m[1]}${m[2]}${m[3]}` };
}

// "2026-11" -> "novembro de 2026"
function nomeDoMes(mes) {
    const m = lerMes(mes);
    return m ? `${NOMES_MES[+m.mes - 1]} de ${m.ano}` : String(mes);
}

// Ordem dos ataques: guerra (warId) e depois a ordem do ataque na guerra,
// que fica no fim do idAtaque ("#TAG_warId_7").
function ordemDoAtaque(a) {
    const n = parseInt(String(a.idAtaque || "").split("_").pop(), 10);
    return Number.isFinite(n) ? n : 0;
}

function montarRetrospectiva({ mes, snapshot = [], ataques = [], defesasDoMes = null, guerras = [] }) {
    const info = lerMes(mes);
    if (!info) throw new Error(`Mês inválido: ${mes}`);

    const ranking = ordenarRanking(snapshot);
    const doRanking = new Map(ranking.map(j => [String(j.tag || "").toUpperCase(), j]));
    const resumo = j => ({ tag: j.tag || null, nome: j.nome, cv: j.cv ?? null });

    // ---------- pódio ----------
    const podio = ranking.slice(0, 3).map(j => ({
        ...resumo(j),
        posicao: j.posicao,
        guerras: j.guerras || 0,
        mediaEstrelas: j.mediaEstrelas ?? (j.guerras ? +(j.totalEstrelas / j.guerras).toFixed(2) : 0),
        mediaPorcentagem: j.mediaPorcentagem ?? 0
    }));

    // ---------- ataques do mês, por jogador do ranking ----------
    // Só entram guerras do mês e jogadores que estão no ranking arquivado
    // (Liga não entra: os ataques da Liga não são registrados aqui).
    const doMes = ataques
        .filter(a => String(a.warId || "").startsWith(info.prefixoGuerra))
        .filter(a => doRanking.has(String(a.tagJogador || "").toUpperCase()));

    const porJogador = new Map();
    for (const a of doMes) {
        const tag = String(a.tagJogador).toUpperCase();
        if (!porJogador.has(tag)) porJogador.set(tag, []);
        porJogador.get(tag).push(a);
    }

    const estatisticas = [];
    for (const [tag, lista] of porJogador) {
        lista.sort((x, y) => String(x.warId).localeCompare(String(y.warId)) || ordemDoAtaque(x) - ordemDoAtaque(y));
        let melhorSeq = 0, corrida = 0, triplas = 0;
        for (const a of lista) {
            if (a.estrelas === 3) { triplas++; corrida++; melhorSeq = Math.max(melhorSeq, corrida); }
            else corrida = 0;
        }
        estatisticas.push({ ...resumo(doRanking.get(tag)), ataques: lista.length, triplas, melhorSeq });
    }

    // ---------- quem mais fez 3★ (empate: quem precisou de menos ataques) ----------
    const triplas = estatisticas
        .filter(j => j.triplas > 0)
        .sort((a, b) => b.triplas - a.triplas || a.ataques - b.ataques || String(a.nome).localeCompare(String(b.nome)))
        .slice(0, 3)
        .map(j => ({ tag: j.tag, nome: j.nome, cv: j.cv, triplas: j.triplas, ataques: j.ataques,
            taxa: Math.round(j.triplas / j.ataques * 100) }));

    // ---------- melhor sequência (mínimo 2 seguidos) ----------
    const seq = estatisticas
        .filter(j => j.melhorSeq >= 2)
        .sort((a, b) => b.melhorSeq - a.melhorSeq || b.triplas - a.triplas || String(a.nome).localeCompare(String(b.nome)));
    const sequencia = seq[0]
        ? { tag: seq[0].tag, nome: seq[0].nome, cv: seq[0].cv, seguidos: seq[0].melhorSeq,
            empatados: seq.filter(j => j.melhorSeq === seq[0].melhorSeq).length - 1 }
        : null;

    // ---------- Muralha do Mês ----------
    const m0 = rankingDefesasDoMes(defesasDoMes)[0];
    const muralha = m0
        ? { tag: m0.tag, nome: m0.nome, cv: m0.cv ?? null, seguradas: m0.seguradas,
            perfeitas: m0.defesasPerfeitas || 0, ataquesSofridos: m0.ataquesSofridos }
        : null;

    // ---------- números do mês ----------
    const guerrasDoMes = (guerras || []).filter(g => String(g.warId || "").startsWith(info.prefixoGuerra));
    const idsGuerras = new Set([
        ...guerrasDoMes.map(g => g.warId),
        ...(defesasDoMes?.guerras || []),
        ...doMes.map(a => a.warId)
    ]);
    const conta = r => guerrasDoMes.filter(g => g.resultado === r).length;
    const totalTriplas = doMes.filter(a => a.estrelas === 3).length;
    const numeros = {
        participantes: ranking.length,
        guerras: idsGuerras.size,
        // vitórias só das guerras que estão guardadas em detalhe (as 80 mais recentes)
        vitorias: guerrasDoMes.length ? conta("vitoria") : null,
        derrotas: guerrasDoMes.length ? conta("derrota") : null,
        empates: guerrasDoMes.length ? conta("empate") : null,
        ataques: doMes.length,
        triplas: totalTriplas,
        taxaTriplas: doMes.length ? Math.round(totalTriplas / doMes.length * 100) : null,
        estrelas: doMes.reduce((n, a) => n + (a.estrelas || 0), 0)
    };

    return { mes, nome: nomeDoMes(mes), podio, triplas, muralha, sequencia, numeros };
}

// A única mensagem do mês no grupo. Curta: pódio + 3 destaques + link.
function textoWhatsApp(r, link) {
    const nome = r.nome.charAt(0).toUpperCase() + r.nome.slice(1);
    const linhas = [`📅 *Retrospectiva de ${nome}*`, ""];
    const medalhas = ["🥇", "🥈", "🥉"];
    if (r.podio.length) {
        r.podio.forEach((j, i) => linhas.push(`${medalhas[i]} ${j.nome}`));
        linhas.push("");
    }
    if (r.triplas[0]) linhas.push(`⭐ *Mais 3★:* ${r.triplas[0].nome} (${r.triplas[0].triplas})`);
    if (r.muralha) linhas.push(`🛡️ *Muralha:* ${r.muralha.nome} (segurou ${r.muralha.seguradas})`);
    if (r.sequencia) linhas.push(`🔥 *Sequência:* ${r.sequencia.nome} (${r.sequencia.seguidos} seguidos de 3★)`);

    const n = r.numeros;
    const partes = [];
    if (n.guerras) partes.push(`${n.guerras} ${n.guerras === 1 ? "guerra" : "guerras"}`);
    if (n.vitorias != null && n.guerras) partes.push(`${n.vitorias} ${n.vitorias === 1 ? "vitória" : "vitórias"}`);
    if (n.taxaTriplas != null) partes.push(`${n.taxaTriplas}% de 3★`);
    if (partes.length) linhas.push("", `📊 ${partes.join(" · ")}`);

    if (link) linhas.push("", link);
    return linhas.join("\n");
}

// Quando mandar a mensagem do mês. O ranking fecha dia 1 às 00:05, mas
// uma guerra que começou no fim do mês ainda pode estar rolando (ela
// entra no mês dela quando acaba). Então:
//   - dias 1 a 3, às 20h de Brasília, o servidor tenta;
//   - se ainda tem guerra do mês fechado em andamento, espera o dia seguinte;
//   - no dia 3 manda de qualquer jeito;
//   - nunca manda duas vezes o mesmo mês.
function decidirAviso({ mes, diaBR, jaAvisados = [], guerraAtual = null }) {
    const info = lerMes(mes);
    if (!info || info.prefixo) return { enviar: false, motivo: "mês inválido" };
    if (jaAvisados.includes(mes)) return { enviar: false, motivo: "já avisado" };
    if (diaBR < 1 || diaBR > 3) return { enviar: false, motivo: "fora dos dias 1 a 3" };
    const emAndamento = guerraAtual && ["preparation", "inWar"].includes(guerraAtual.state)
        && String(guerraAtual.preparationStartTime || "").startsWith(info.prefixoGuerra);
    if (emAndamento && diaBR < 3) return { enviar: false, motivo: "guerra do mês ainda em andamento" };
    return { enviar: true };
}

module.exports = { lerMes, nomeDoMes, montarRetrospectiva, textoWhatsApp, decidirAviso };
