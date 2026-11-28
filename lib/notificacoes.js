// ============================================================
// REGRAS DAS NOTIFICAÇÕES PUSH (contas seguidas e preferências)
// ============================================================

// Limpa a lista de contas que um celular segue: maiúsculas, com "#",
// só tags válidas, sem repetidas e no máximo 10.
function normalizarTagsSeguidas(lista) {
    if (!Array.isArray(lista)) return [];
    const limpas = lista
        .map(t => String(t || "").trim().toUpperCase())
        .map(t => (t.startsWith("#") ? t : `#${t}`))
        .filter(t => /^#[0-9A-Z]{3,15}$/.test(t));
    return [...new Set(limpas)].slice(0, 10);
}

// Tipos de aviso que cada celular pode ligar/desligar no Meu Painel.
// Sem preferência gravada (inscrições antigas) = tudo ligado.
const TIPOS_AVISO = ["pendente", "resumo", "sequencia", "cla"];

function normalizarPrefs(obj) {
    const prefs = {};
    for (const t of TIPOS_AVISO) prefs[t] = !(obj && obj[t] === false);
    return prefs;
}

const querAviso = (sub, tipo) => !(sub.prefs && sub.prefs[tipo] === false);

// ["Ana", "Bia", "Caio"] -> "Ana, Bia e Caio"
function juntarNomes(nomes) {
    if (nomes.length <= 1) return nomes.join("");
    return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

module.exports = { TIPOS_AVISO, normalizarTagsSeguidas, normalizarPrefs, querAviso, juntarNomes };
