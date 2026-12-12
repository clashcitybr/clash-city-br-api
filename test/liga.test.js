const { test } = require("node:test");
const assert = require("node:assert/strict");
const liga = require("../liga-guerras");

test("parseDataCoC entende o formato da Supercell", () => {
    assert.equal(liga.parseDataCoC("20261128T180000.000Z").toISOString(), "2026-11-28T18:00:00.000Z");
    assert.equal(liga.parseDataCoC("curto"), null);
    assert.equal(liga.parseDataCoC(null), null);
});

test("resultadoDe: estrelas primeiro, depois destruição", () => {
    assert.equal(liga.resultadoDe({ stars: 20, destructionPercentage: 50 }, { stars: 18, destructionPercentage: 90 }), "vitoria");
    assert.equal(liga.resultadoDe({ stars: 20, destructionPercentage: 80 }, { stars: 20, destructionPercentage: 85 }), "derrota");
    assert.equal(liga.resultadoDe({ stars: 20, destructionPercentage: 80 }, { stars: 20, destructionPercentage: 80 }), "empate");
});

test("distribuicaoCV agrupa por faixa", () => {
    assert.deepEqual(liga.distribuicaoCV([18, 17, 17, 16, 15, 12]), { cv19: 0, cv18: 1, cv17: 2, cv16: 1, cv15menos: 2 });
});

test("perfilDoTime ordena pela posição no mapa e calcula o CV médio", () => {
    const p = liga.perfilDoTime([
        { mapPosition: 2, townhallLevel: 16 },
        { mapPosition: 1, townhallLevel: 17 },
        { mapPosition: 3, townhallLevel: 15 }
    ]);
    assert.deepEqual(p.cvs, [17, 16, 15]);
    assert.equal(p.cvMedio, 16);
    assert.equal(p.tamanho, 3);
});

test("somarGuerra + resumoEstat: taxa de 3 estrelas e destaques", () => {
    const estat = new Map([["#NOS", liga.novaEstat()]]);
    const nos = { tag: "#NOS", members: [
        { tag: "#A", name: "Ana", townhallLevel: 17, attacks: [{ stars: 3, destructionPercentage: 100 }] },
        { tag: "#B", name: "Bia", townhallLevel: 16, attacks: [{ stars: 2, destructionPercentage: 80 }] }
    ] };
    const eles = { tag: "#ELES", members: [
        { tag: "#X", attacks: [{ stars: 3, destructionPercentage: 100 }, { stars: 1, destructionPercentage: 40 }] }
    ] };
    liga.somarGuerra(estat, nos, eles);
    const r = liga.resumoEstat(estat.get("#NOS"));
    assert.equal(r.ataques, 2);
    assert.equal(r.taxaTripla, 50);
    assert.equal(r.mediaEstrelas, 2.5);
    assert.equal(r.defesas, 2);
    assert.equal(r.taxaTriplaSofrida, 50);
    assert.equal(r.destaques[0].nome, "Ana");
});

test("montarRaioX compara os CVs posição por posição", () => {
    const nos = { tag: "#NOS", members: [{ mapPosition: 1, townhallLevel: 17 }, { mapPosition: 2, townhallLevel: 15 }] };
    const eles = { tag: "#ELES", members: [{ mapPosition: 1, townhallLevel: 16 }, { mapPosition: 2, townhallLevel: 16 }] };
    const r = liga.montarRaioX(nos, eles, new Map());
    assert.equal(r.vantagemNos, 1);
    assert.equal(r.vantagemEles, 1);
    assert.deepEqual(r.espelho[0], { posicao: 1, nos: 17, eles: 16 });
    assert.equal(r.nos.cvs, undefined);
});
