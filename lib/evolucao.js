// ============================================================
// EVOLUÇÃO DA CONTA E CONQUISTAS (perfil do jogador)
// ============================================================

// Soma os níveis de um objeto { nome: nivel } (heróis ou equipamentos).
const somaNiveis = obj => Object.values(obj || {}).reduce((n, v) => n + (v || 0), 0);

// Compara duas fotos seguidas e lista o que subiu
function melhoriasEntre(antes, depois) {
    const lista = [];
    if (depois.cv > antes.cv) lista.push({ data: depois.data, tipo: "cv", nome: "Centro de Vila", de: antes.cv, para: depois.cv });
    else if (depois.armaCv && depois.armaCv > (antes.armaCv || 0) && depois.cv === antes.cv)
        lista.push({ data: depois.data, tipo: "arma", nome: "Arma do CV", de: antes.armaCv || 0, para: depois.armaCv });
    for (const [nome, nivel] of Object.entries(depois.herois || {})) {
        const ant = antes.herois?.[nome] || 0;
        if (nivel > ant) lista.push({ data: depois.data, tipo: "heroi", nome, de: ant, para: nivel });
    }
    for (const [nome, nivel] of Object.entries(depois.equipamentos || {})) {
        const ant = antes.equipamentos?.[nome] || 0;
        if (nivel > ant) lista.push({ data: depois.data, tipo: "equip", nome, de: ant, para: nivel });
    }
    return lista;
}

const NIVEIS = ["Bronze", "Prata", "Ouro", "Diamante"];

// Uma conquista com 4 níveis: `metas` são os valores para Bronze, Prata, Ouro e Diamante.
function conquistaPorNivel(base, valor, metas) {
    let nivel = -1;
    metas.forEach((m, i) => { if (valor >= m) nivel = i; });
    const proxima = metas[nivel + 1];
    return {
        ...base,
        conquistada: nivel >= 0,
        nivel: nivel >= 0 ? NIVEIS[nivel] : null,
        valor,
        progresso: proxima ? { atual: valor, meta: proxima } : null
    };
}

module.exports = { somaNiveis, melhoriasEntre, NIVEIS, conquistaPorNivel };
