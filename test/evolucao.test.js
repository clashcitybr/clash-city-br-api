const { test } = require("node:test");
const assert = require("node:assert/strict");
const { somaNiveis, melhoriasEntre, conquistaPorNivel } = require("../lib/evolucao");

test("somaNiveis", () => {
    assert.equal(somaNiveis({ Rei: 90, Rainha: 95, Vazio: null }), 185);
    assert.equal(somaNiveis(undefined), 0);
});

test("melhoriasEntre lista CV, heróis e equipamentos que subiram", () => {
    const antes = { data: "2026-11-01", cv: 15, herois: { Rei: 80 }, equipamentos: { Luva: 10 } };
    const depois = { data: "2026-11-02", cv: 16, herois: { Rei: 81, Guardião: 1 }, equipamentos: { Luva: 10 } };
    assert.deepEqual(melhoriasEntre(antes, depois), [
        { data: "2026-11-02", tipo: "cv", nome: "Centro de Vila", de: 15, para: 16 },
        { data: "2026-11-02", tipo: "heroi", nome: "Rei", de: 80, para: 81 },
        { data: "2026-11-02", tipo: "heroi", nome: "Guardião", de: 0, para: 1 }
    ]);
});

test("melhoriasEntre: arma do CV só conta quando o CV não mudou", () => {
    const r = melhoriasEntre({ data: "a", cv: 16, armaCv: 2 }, { data: "b", cv: 16, armaCv: 3 });
    assert.deepEqual(r, [{ data: "b", tipo: "arma", nome: "Arma do CV", de: 2, para: 3 }]);
});

test("conquistaPorNivel acha o nível e a próxima meta", () => {
    const base = { id: "triplas" };
    assert.deepEqual(conquistaPorNivel(base, 5, [10, 50, 100, 200]),
        { id: "triplas", conquistada: false, nivel: null, valor: 5, progresso: { atual: 5, meta: 10 } });
    assert.equal(conquistaPorNivel(base, 60, [10, 50, 100, 200]).nivel, "Prata");
    const max = conquistaPorNivel(base, 500, [10, 50, 100, 200]);
    assert.equal(max.nivel, "Diamante");
    assert.equal(max.progresso, null);
});
