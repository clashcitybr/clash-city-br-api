// ============================================================
// TRADUÇÕES DO RESUMO DOS CLÃS
// ============================================================
const LIGAS_PT = {
    "Champion League": "Campeão", "Master League": "Mestre", "Crystal League": "Cristal",
    "Gold League": "Ouro", "Silver League": "Prata", "Bronze League": "Bronze"
};

// "Crystal League II" -> "Cristal 2"
function traduzirLigaGuerra(nome) {
    if (!nome || nome === "Unranked") return null;
    const m = nome.match(/^(.+ League)\s*(I{1,3})?$/);
    return m && LIGAS_PT[m[1]] ? `${LIGAS_PT[m[1]]}${m[2] ? " " + m[2].length : ""}` : nome;
}

const FREQUENCIA_PT = { always: "Sempre", moreThanOncePerWeek: "Mais de 1x por semana", oncePerWeek: "1x por semana", lessThanOncePerWeek: "Menos de 1x por semana", never: "Nunca", unknown: null };

module.exports = { LIGAS_PT, traduzirLigaGuerra, FREQUENCIA_PT };
