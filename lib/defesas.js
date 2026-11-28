// ============================================================
// REGRAS DAS DEFESAS DE GUERRA ("Muralha do Mês" e perfil)
// Funções puras: recebem os dados e devolvem o resultado, sem ler
// nem gravar arquivo. Quem guarda tudo em disco é o server.js.
// ============================================================

// Ataques sofridos em ordem: conta quantos a base segurou até cair (3 estrelas).
// "fresh" = caiu logo no 1º ataque, ou seja, a vila não teve defesa.
function resumirDefesa(ataquesContra) {
    if (!ataquesContra.length) return { atacada: false };
    const ordenados = [...ataquesContra].sort((a, b) => (a.order || 0) - (b.order || 0));
    let seguradas = 0, caiuNo = null, melhorEstrelas = 0, melhorDestruicao = 0;
    for (let i = 0; i < ordenados.length; i++) {
        const estrelas = ordenados[i].stars || 0;
        const destruicao = ordenados[i].destructionPercentage || 0;
        if (estrelas > melhorEstrelas || (estrelas === melhorEstrelas && destruicao > melhorDestruicao)) {
            melhorEstrelas = estrelas; melhorDestruicao = destruicao;
        }
        if (estrelas >= 3) { caiuNo = i + 1; break; }
        seguradas++;
    }
    return {
        atacada: true,
        ataquesSofridos: ordenados.length,
        seguradas,
        caiuNo,
        fresh: caiuNo === 1,
        melhorEstrelas,
        melhorDestruicao
    };
}

// Texto curto da defesa usado nos avisos de fim de guerra.
function textoDefesaCurto(d) {
    if (!d || d.parcial) return null;
    if (!d.atacada) return "🛡️ não foi atacado";
    if (d.fresh) return "💥 tomou PT fresh";
    if (d.caiuNo === null) return `🛡️ segurou ${d.seguradas} e não tomou PT`;
    return `🛡️ segurou ${d.seguradas}, caiu no ${d.caiuNo}º ataque`;
}

// Regra da Muralha: só conta como DEFESA a base que tomou 0, 1 ou 2 estrelas.
// Tomou 3 estrelas = a defesa caiu, não soma nada.
// Os meses gravados antes dessa regra só têm totais; aqui eles são separados.
// 3 estrelas sempre é 100% de destruição, então estrelas e destruição das que
// seguraram saem exatas; só a quantidade fica estimada (pega a menor possível)
// quando o jogador teve defesas misturadas.
function estimarSeguradas(j) {
    const d = j.defesas || 0, S = j.estrelasTomadas || 0, D = j.destruicaoTomada || 0, p = j.defesasPerfeitas || 0;
    let h = null;
    for (let tent = p; tent <= d; tent++) {           // menor quantidade que fecha a conta
        const caidas = d - tent, estrelas = S - 3 * caidas, destr = D - 100 * caidas;
        const comEstrela = tent - p;
        if (estrelas < comEstrela || estrelas > 2 * comEstrela) continue;
        if (destr < 0 || (tent > 0 && destr >= 100 * tent)) continue;
        h = tent; break;
    }
    if (h === null) h = p;
    const caidas = d - h;
    return {
        seguradas: h,
        estrelasSeguradas: Math.max(0, S - 3 * caidas),
        destruicaoSegurada: Math.max(0, D - 100 * caidas)
    };
}

// Soma as defesas de uma guerra encerrada em `doMes` ({ guerras, jogadores }).
// Conta CADA ataque que a base sofreu, na ordem em que aconteceram:
//   - 0, 1 ou 2 estrelas = defesa segurada;
//   - o ataque que deu 3 estrelas = a base caiu, e daí pra frente NADA mais conta
//     (quem ataca depois disso é só pra bônus/limpeza, não é defesa de verdade).
// Altera `doMes.jogadores` e devolve quantos ataques foram contados.
function somarDefesasNoMes(doMes, dadosGuerra) {
    // Ataques do adversário contra a nossa base, agrupados por defensor
    const nossos = new Map((dadosGuerra.clan?.members || []).map(p => [p.tag, p]));
    const ataquesPorBase = new Map();
    for (const inimigo of dadosGuerra.opponent?.members || []) {
        for (const atq of inimigo.attacks || []) {
            if (!nossos.has(atq.defenderTag)) continue;
            if (!ataquesPorBase.has(atq.defenderTag)) ataquesPorBase.set(atq.defenderTag, []);
            ataquesPorBase.get(atq.defenderTag).push(atq);
        }
    }

    // Se a API não mandou os ataques do adversário, usa só o melhor ataque (regra antiga)
    if (ataquesPorBase.size === 0) {
        for (const p of nossos.values()) {
            if (p.opponentAttacks > 0 && p.bestOpponentAttack) ataquesPorBase.set(p.tag, [p.bestOpponentAttack]);
        }
    }

    let contadas = 0;
    for (const [tag, ataques] of ataquesPorBase) {
        const p = nossos.get(tag);
        const j = doMes.jogadores[tag] || (doMes.jogadores[tag] = {
            nome: p.name, cv: p.townhallLevel,
            defesas: 0, estrelasTomadas: 0, destruicaoTomada: 0, defesasPerfeitas: 0,
            seguradas: 0, estrelasSeguradas: 0, destruicaoSegurada: 0
        });
        j.nome = p.name;
        j.cv = p.townhallLevel;

        ataques.sort((x, y) => (x.order || 0) - (y.order || 0));
        for (const atq of ataques) {
            const estrelas = atq.stars || 0;
            const destruicao = atq.destructionPercentage || 0;
            j.defesas += 1;                                  // ataques que contaram
            j.estrelasTomadas += estrelas;
            j.destruicaoTomada += destruicao;
            contadas++;
            if (estrelas >= 3) break;                        // caiu: o resto não conta
            j.seguradas = (j.seguradas || 0) + 1;
            j.estrelasSeguradas = (j.estrelasSeguradas || 0) + estrelas;
            j.destruicaoSegurada = (j.destruicaoSegurada || 0) + destruicao;
            if (estrelas === 0) j.defesasPerfeitas += 1;
        }
    }
    return contadas;
}

// Ranking da Muralha do Mês: quem mais segurou, depois mais defesas perfeitas,
// depois quem tomou menos estrelas e menos destruição em média.
function rankingDefesasDoMes(doMes) {
    return Object.entries(doMes?.jogadores || {})
        .map(([tag, j]) => {
            const seguradas = j.seguradas || 0;
            return {
                tag, ...j,
                seguradas,
                ataquesSofridos: j.defesas,
                caidas: j.defesas - seguradas,
                mediaEstrelas: seguradas ? +(j.estrelasSeguradas / seguradas).toFixed(2) : null,
                mediaDestruicao: seguradas ? +(j.destruicaoSegurada / seguradas).toFixed(1) : null
            };
        })
        .filter(j => j.seguradas > 0)
        .sort((a, b) => b.seguradas - a.seguradas
            || b.defesasPerfeitas - a.defesasPerfeitas
            || a.mediaEstrelas - b.mediaEstrelas
            || a.mediaDestruicao - b.mediaDestruicao);
}

module.exports = { resumirDefesa, textoDefesaCurto, estimarSeguradas, somarDefesasNoMes, rankingDefesasDoMes };
