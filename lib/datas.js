// ============================================================
// DATAS
// `agora` é opcional: o servidor sempre usa a hora atual, e os
// testes passam uma data fixa.
// ============================================================

// Mês atual no formato AAAA-MM, no horário do servidor.
function mesAtualTexto(agora = new Date()) {
    return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
}

// Dia de hoje no horário de Brasília, no formato AAAA-MM-DD.
function hojeBR(agora = new Date()) {
    return agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

module.exports = { mesAtualTexto, hojeBR };
