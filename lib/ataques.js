// ============================================================
// VALIDAÇÃO DOS ATAQUES RECOMENDADOS (página "Ataques")
// ============================================================
const DIFICULDADES = ["facil", "medio", "dificil"];

// Converte para texto, tira espaços das pontas e corta no tamanho máximo.
const texto = (v, max) => String(v ?? "").trim().slice(0, max);

// Valida o que veio do painel. Devolve { erro } ou { exercito }.
function validarExercito(corpo) {
    const cv = parseInt(corpo?.cv, 10);
    const nome = texto(corpo?.nome, 60);
    const link = texto(corpo?.link, 600);
    const dificuldade = DIFICULDADES.includes(corpo?.dificuldade) ? corpo.dificuldade : "medio";
    const video = texto(corpo?.video, 300);

    if (!(cv >= 1 && cv <= 30)) return { erro: "Escolha o Centro de Vila." };
    if (!nome) return { erro: "Dê um nome para o ataque." };
    // Só aceita o link oficial de "copiar exército" do jogo
    if (!/^https:\/\/link\.clashofclans\.com\/\S*action=CopyArmy\S*army=/i.test(link)) {
        return { erro: "O link precisa ser o de copiar exército do jogo (link.clashofclans.com ... action=CopyArmy)." };
    }
    // Vídeo é opcional; quando vier, só aceita YouTube ou Instagram
    if (video && !/^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be|instagram\.com)\/\S+$/i.test(video)) {
        return { erro: "O vídeo precisa ser um link do YouTube ou do Instagram." };
    }
    return {
        exercito: {
            cv, nome, link, dificuldade,
            composicao: texto(corpo?.composicao, 200),
            dica: texto(corpo?.dica, 500),
            video
        }
    };
}

module.exports = { DIFICULDADES, texto, validarExercito };
