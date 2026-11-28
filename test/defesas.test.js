const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { resumirDefesa, textoDefesaCurto, estimarSeguradas, somarDefesasNoMes, rankingDefesasDoMes } = require("../lib/defesas");

const atq = (order, stars, destructionPercentage, extra = {}) => ({ order, stars, destructionPercentage, ...extra });

describe("resumirDefesa", () => {
    test("base que não foi atacada", () => {
        assert.deepEqual(resumirDefesa([]), { atacada: false });
    });

    test("segura dois ataques e cai no terceiro, mesmo fora de ordem", () => {
        const r = resumirDefesa([atq(9, 3, 100), atq(2, 1, 60), atq(5, 2, 85)]);
        assert.equal(r.seguradas, 2);
        assert.equal(r.caiuNo, 3);
        assert.equal(r.fresh, false);
        assert.equal(r.melhorEstrelas, 3);
        assert.equal(r.melhorDestruicao, 100);
    });

    test("3 estrelas no primeiro ataque é PT fresh", () => {
        const r = resumirDefesa([atq(1, 3, 100), atq(2, 3, 100)]);
        assert.equal(r.fresh, true);
        assert.equal(r.seguradas, 0);
        assert.equal(r.ataquesSofridos, 2);
    });

    test("não caiu: caiuNo fica null", () => {
        const r = resumirDefesa([atq(1, 2, 90), atq(2, 2, 95)]);
        assert.equal(r.caiuNo, null);
        assert.equal(r.seguradas, 2);
        assert.equal(r.melhorDestruicao, 95);
    });

    test("não altera a lista recebida", () => {
        const lista = [atq(2, 1, 50), atq(1, 0, 20)];
        resumirDefesa(lista);
        assert.equal(lista[0].order, 2);
    });
});

describe("textoDefesaCurto", () => {
    test("cada situação tem um texto", () => {
        assert.equal(textoDefesaCurto(null), null);
        assert.equal(textoDefesaCurto({ parcial: true }), null);
        assert.equal(textoDefesaCurto({ atacada: false }), "🛡️ não foi atacado");
        assert.equal(textoDefesaCurto({ atacada: true, fresh: true }), "💥 tomou PT fresh");
        assert.equal(textoDefesaCurto({ atacada: true, caiuNo: null, seguradas: 3 }), "🛡️ segurou 3 e não tomou PT");
        assert.equal(textoDefesaCurto({ atacada: true, caiuNo: 2, seguradas: 1 }), "🛡️ segurou 1, caiu no 2º ataque");
    });
});

describe("estimarSeguradas (migração dos meses antigos)", () => {
    test("todas as defesas seguraram", () => {
        // 2 defesas: uma de 0★ (perfeita) e uma de 2★ / 80%
        const r = estimarSeguradas({ defesas: 2, estrelasTomadas: 2, destruicaoTomada: 110, defesasPerfeitas: 1 });
        assert.deepEqual(r, { seguradas: 2, estrelasSeguradas: 2, destruicaoSegurada: 110 });
    });

    test("separa a defesa que caiu (3★ = 100%)", () => {
        // 1 segurou com 1★/40% e 1 caiu com 3★/100%
        const r = estimarSeguradas({ defesas: 2, estrelasTomadas: 4, destruicaoTomada: 140, defesasPerfeitas: 0 });
        assert.deepEqual(r, { seguradas: 1, estrelasSeguradas: 1, destruicaoSegurada: 40 });
    });

    test("jogador sem dados", () => {
        assert.deepEqual(estimarSeguradas({}), { seguradas: 0, estrelasSeguradas: 0, destruicaoSegurada: 0 });
    });
});

describe("somarDefesasNoMes", () => {
    const guerra = {
        clan: { members: [
            { tag: "#A", name: "Ana", townhallLevel: 16 },
            { tag: "#B", name: "Bia", townhallLevel: 15 }
        ] },
        opponent: { members: [
            { tag: "#X", attacks: [atq(1, 2, 90, { defenderTag: "#A" }), atq(4, 3, 100, { defenderTag: "#B" })] },
            { tag: "#Y", attacks: [atq(2, 3, 100, { defenderTag: "#A" }), atq(3, 0, 30, { defenderTag: "#B" })] },
            { tag: "#Z", attacks: [atq(5, 3, 100, { defenderTag: "#A" })] }   // depois de cair: não conta
        ] }
    };

    test("conta até a base cair e ignora o resto", () => {
        const doMes = { guerras: [], jogadores: {} };
        const contadas = somarDefesasNoMes(doMes, guerra);
        assert.equal(contadas, 4);

        const ana = doMes.jogadores["#A"];
        assert.equal(ana.defesas, 2);
        assert.equal(ana.seguradas, 1);
        assert.equal(ana.estrelasSeguradas, 2);
        assert.equal(ana.cv, 16);

        const bia = doMes.jogadores["#B"];
        assert.equal(bia.seguradas, 1);
        assert.equal(bia.defesasPerfeitas, 1);
        assert.equal(bia.estrelasTomadas, 3);
    });

    test("soma em cima do que o mês já tinha", () => {
        const doMes = { guerras: [], jogadores: {} };
        somarDefesasNoMes(doMes, guerra);
        somarDefesasNoMes(doMes, guerra);
        assert.equal(doMes.jogadores["#A"].seguradas, 2);
    });

    test("sem ataques do adversário, usa o melhor ataque (regra antiga)", () => {
        const doMes = { guerras: [], jogadores: {} };
        const contadas = somarDefesasNoMes(doMes, {
            clan: { members: [
                { tag: "#A", name: "Ana", townhallLevel: 16, opponentAttacks: 2, bestOpponentAttack: atq(1, 1, 45) },
                { tag: "#B", name: "Bia", townhallLevel: 15, opponentAttacks: 0 }
            ] },
            opponent: { members: [] }
        });
        assert.equal(contadas, 1);
        assert.equal(doMes.jogadores["#A"].seguradas, 1);
        assert.equal(doMes.jogadores["#B"], undefined);
    });
});

describe("rankingDefesasDoMes", () => {
    test("ordena por seguradas e tira quem não segurou nada", () => {
        const ranking = rankingDefesasDoMes({ jogadores: {
            "#A": { nome: "Ana", defesas: 3, seguradas: 2, defesasPerfeitas: 0, estrelasSeguradas: 3, destruicaoSegurada: 150 },
            "#B": { nome: "Bia", defesas: 4, seguradas: 4, defesasPerfeitas: 1, estrelasSeguradas: 5, destruicaoSegurada: 260 },
            "#C": { nome: "Caio", defesas: 2, seguradas: 0, defesasPerfeitas: 0, estrelasSeguradas: 0, destruicaoSegurada: 0 }
        } });
        assert.deepEqual(ranking.map(j => j.tag), ["#B", "#A"]);
        assert.equal(ranking[0].caidas, 0);
        assert.equal(ranking[0].mediaEstrelas, 1.25);
        assert.equal(ranking[1].caidas, 1);
        assert.equal(ranking[1].mediaDestruicao, 75);
    });

    test("empate em seguradas: menos estrelas tomadas fica na frente", () => {
        const ranking = rankingDefesasDoMes({ jogadores: {
            "#A": { defesas: 2, seguradas: 2, defesasPerfeitas: 0, estrelasSeguradas: 4, destruicaoSegurada: 160 },
            "#B": { defesas: 2, seguradas: 2, defesasPerfeitas: 0, estrelasSeguradas: 2, destruicaoSegurada: 160 }
        } });
        assert.equal(ranking[0].tag, "#B");
    });

    test("mês sem dados", () => {
        assert.deepEqual(rankingDefesasDoMes(undefined), []);
    });
});
