// ============================================================
// CRITÉRIO ÚNICO DO RANKING — usado no fechamento do mês, no
// histórico e no Hall da Fama, igual ao ranking ao vivo do site:
//   1º mais guerras (valoriza quem participa)
//   2º maior média de estrelas
//   3º maior média de destruição
//   4º maior Centro de Vila
// Devolve só quem guerreou no mês, já com a posição recalculada.
// ============================================================
function ordenarRanking(lista) {
    const media = (total, guerras, guardada) =>
        (guerras > 0 && typeof total === "number") ? total / guerras : (guardada || 0);

    return (Array.isArray(lista) ? lista : [])
        .filter(j => j && (j.guerras ?? 1) > 0)
        .map(j => ({
            j,
            guerras: j.guerras || 0,
            estrelas: media(j.totalEstrelas, j.guerras, j.mediaEstrelas),
            // a média de destruição guardada já vem dividida por 2 (2 ataques)
            destruicao: media(j.totalDestruicao, j.guerras, (j.mediaPorcentagem || 0) * 2),
            cv: Number(j.cv) || 0
        }))
        .sort((a, b) =>
            b.guerras - a.guerras ||
            b.estrelas - a.estrelas ||
            b.destruicao - a.destruicao ||
            b.cv - a.cv)
        .map((x, i) => ({ ...x.j, posicao: i + 1 }));
}

module.exports = { ordenarRanking };
