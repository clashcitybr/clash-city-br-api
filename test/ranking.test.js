const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ordenarRanking } = require("../lib/ranking");

test("quem jogou mais guerras fica na frente", () => {
    const r = ordenarRanking([
        { nome: "Ana", guerras: 3, totalEstrelas: 12, totalDestruicao: 500, cv: 15 },
        { nome: "Bia", guerras: 5, totalEstrelas: 10, totalDestruicao: 400, cv: 14 }
    ]);
    assert.deepEqual(r.map(j => [j.nome, j.posicao]), [["Bia", 1], ["Ana", 2]]);
});

test("desempata por média de estrelas, depois destruição, depois CV", () => {
    const r = ordenarRanking([
        { nome: "Cv baixo", guerras: 2, totalEstrelas: 10, totalDestruicao: 380, cv: 14 },
        { nome: "Menos estrelas", guerras: 2, totalEstrelas: 8, totalDestruicao: 400, cv: 17 },
        { nome: "Mais destruição", guerras: 2, totalEstrelas: 10, totalDestruicao: 390, cv: 13 },
        { nome: "Cv alto", guerras: 2, totalEstrelas: 10, totalDestruicao: 380, cv: 16 }
    ]);
    assert.deepEqual(r.map(j => j.nome), ["Mais destruição", "Cv alto", "Cv baixo", "Menos estrelas"]);
});

test("usa as médias guardadas quando não há totais (temporadas antigas)", () => {
    const r = ordenarRanking([
        { nome: "A", guerras: 2, mediaEstrelas: 4, mediaPorcentagem: 80 },
        { nome: "B", guerras: 2, mediaEstrelas: 4, mediaPorcentagem: 90 }
    ]);
    assert.equal(r[0].nome, "B");
});

test("tira quem não guerreou e aceita entrada inválida", () => {
    assert.deepEqual(ordenarRanking([{ nome: "X", guerras: 0 }, null]), []);
    assert.deepEqual(ordenarRanking(undefined), []);
});

test("mantém os campos originais de cada jogador", () => {
    const [j] = ordenarRanking([{ nome: "Ana", tag: "#A", guerras: 1, totalEstrelas: 3 }]);
    assert.equal(j.tag, "#A");
    assert.equal(j.posicao, 1);
});
