const { test } = require("node:test");
const assert = require("node:assert/strict");
const { lerMes, nomeDoMes, montarRetrospectiva, textoWhatsApp, decidirAviso } = require("../lib/retrospectiva");

const jog = (tag, nome, guerras, estrelas) => ({
    tag, nome, cv: 17, guerras, totalEstrelas: estrelas, totalDestruicao: guerras * 180,
    mediaEstrelas: +(estrelas / guerras).toFixed(2), mediaPorcentagem: 90
});
const snapshot = [jog("#A", "Ana", 4, 22), jog("#B", "Bia", 4, 20), jog("#C", "Caio", 3, 18), jog("#D", "Duda", 2, 12)];

// ataques: "#TAG_warId_ordem"
const atq = (tag, warId, ordem, estrelas) => ({ idAtaque: `${tag}_${warId}_${ordem}`, tagJogador: tag, warId, estrelas, destruicao: estrelas === 3 ? 100 : 70 });
const W1 = "20261103T100000.000Z", W2 = "20261110T100000.000Z", W3 = "20261117T100000.000Z", OUT = "20261001T100000.000Z", DEZ = "20261201T100000.000Z";
const ataques = [
    // Ana: 3,3 | 3,2 | 3,3  -> 5 triplas, melhor sequência 3 (W2 2º ataque quebra)
    atq("#A", W1, 4, 3), atq("#A", W1, 20, 3), atq("#A", W2, 3, 3), atq("#A", W2, 18, 2), atq("#A", W3, 5, 3), atq("#A", W3, 21, 3),
    // Bia: 3,3 | 3,3 -> 4 triplas, sequência 4 (a ordem é por guerra, não por data de gravação)
    atq("#B", W2, 9, 3), atq("#B", W1, 25, 3), atq("#B", W1, 2, 3), atq("#B", W2, 30, 3),
    // Caio: 2,2 -> nada
    atq("#C", W1, 7, 2), atq("#C", W1, 22, 2),
    // fora do mês e quem não está no ranking: não contam
    atq("#A", OUT, 1, 3), atq("#A", DEZ, 1, 3), atq("#Z", W1, 1, 3)
];
const defesasDoMes = {
    guerras: [W1, W2, W3],
    jogadores: {
        "#C": { nome: "Caio", cv: 17, defesas: 4, seguradas: 3, estrelasSeguradas: 2, destruicaoSegurada: 150, defesasPerfeitas: 1 },
        "#D": { nome: "Duda", cv: 16, defesas: 2, seguradas: 2, estrelasSeguradas: 1, destruicaoSegurada: 60, defesasPerfeitas: 1 }
    }
};
const guerras = [
    { warId: W1, resultado: "vitoria" }, { warId: W2, resultado: "derrota" }, { warId: W3, resultado: "vitoria" },
    { warId: OUT, resultado: "vitoria" }
];

test("lerMes e nomeDoMes", () => {
    assert.equal(lerMes("2026-11").prefixoGuerra, "202611");
    assert.equal(lerMes("exemplo-2026-11").prefixoGuerra, "exemplo-202611");
    assert.equal(lerMes("2026-13"), null);
    assert.equal(lerMes("lixo"), null);
    assert.equal(nomeDoMes("2026-03"), "março de 2026");
});

test("montarRetrospectiva: pódio, 3★, muralha, sequência e números", () => {
    const r = montarRetrospectiva({ mes: "2026-11", snapshot, ataques, defesasDoMes, guerras });
    assert.equal(r.nome, "novembro de 2026");
    assert.deepEqual(r.podio.map(j => j.nome), ["Ana", "Bia", "Caio"]);
    assert.deepEqual(r.podio.map(j => j.posicao), [1, 2, 3]);

    assert.deepEqual(r.triplas.map(j => [j.nome, j.triplas]), [["Ana", 5], ["Bia", 4]]);
    assert.equal(r.triplas[1].taxa, 100);

    assert.equal(r.sequencia.nome, "Bia");
    assert.equal(r.sequencia.seguidos, 4);
    assert.equal(r.sequencia.empatados, 0);

    assert.equal(r.muralha.nome, "Caio");
    assert.equal(r.muralha.seguradas, 3);

    assert.equal(r.numeros.participantes, 4);
    assert.equal(r.numeros.guerras, 3);
    assert.equal(r.numeros.vitorias, 2);
    assert.equal(r.numeros.derrotas, 1);
    assert.equal(r.numeros.ataques, 12);
    assert.equal(r.numeros.triplas, 9);
    assert.equal(r.numeros.taxaTriplas, 75);
});

test("montarRetrospectiva: mês sem ataques nem defesas não quebra", () => {
    const r = montarRetrospectiva({ mes: "2026-11", snapshot: [jog("#A", "Ana", 1, 3)] });
    assert.equal(r.podio.length, 1);
    assert.deepEqual(r.triplas, []);
    assert.equal(r.sequencia, null);
    assert.equal(r.muralha, null);
    assert.equal(r.numeros.taxaTriplas, null);
    assert.equal(r.numeros.vitorias, null);
});

test("montarRetrospectiva: mês inválido dá erro", () => {
    assert.throws(() => montarRetrospectiva({ mes: "xx" }));
});

test("textoWhatsApp: curto, com pódio, destaques e link", () => {
    const r = montarRetrospectiva({ mes: "2026-11", snapshot, ataques, defesasDoMes, guerras });
    const t = textoWhatsApp(r, "https://clashcitybr.github.io/controle-cla/retrospectiva.html?mes=2026-11");
    assert.match(t, /Retrospectiva de Novembro de 2026/);
    assert.match(t, /🥇 Ana\n🥈 Bia\n🥉 Caio/);
    assert.match(t, /Mais 3★:\* Ana \(5\)/);
    assert.match(t, /Muralha:\* Caio \(segurou 3\)/);
    assert.match(t, /Sequência:\* Bia \(4 seguidos de 3★\)/);
    assert.match(t, /3 guerras · 2 vitórias · 75% de 3★/);
    assert.ok(t.endsWith("?mes=2026-11"));
    assert.ok(t.split("\n").length <= 14);
});

test("decidirAviso: uma vez por mês, dias 1 a 3, espera guerra do mês acabar", () => {
    const emGuerra = { state: "inWar", preparationStartTime: "20261130T150000.000Z" };
    assert.equal(decidirAviso({ mes: "2026-11", diaBR: 1 }).enviar, true);
    assert.equal(decidirAviso({ mes: "2026-11", diaBR: 1, jaAvisados: ["2026-11"] }).enviar, false);
    assert.equal(decidirAviso({ mes: "2026-11", diaBR: 1, guerraAtual: emGuerra }).enviar, false);
    assert.equal(decidirAviso({ mes: "2026-11", diaBR: 2, guerraAtual: emGuerra }).enviar, false);
    assert.equal(decidirAviso({ mes: "2026-11", diaBR: 3, guerraAtual: emGuerra }).enviar, true);
    // guerra nova (já de dezembro) não segura o aviso
    assert.equal(decidirAviso({ mes: "2026-11", diaBR: 1, guerraAtual: { state: "preparation", preparationStartTime: DEZ } }).enviar, true);
    assert.equal(decidirAviso({ mes: "2026-11", diaBR: 4 }).enviar, false);
    // mês de exemplo nunca vai para o grupo
    assert.equal(decidirAviso({ mes: "exemplo-2026-11", diaBR: 1 }).enviar, false);
});
