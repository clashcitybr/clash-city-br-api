const { test } = require("node:test");
const assert = require("node:assert/strict");
const { normalizarTagsSeguidas, normalizarPrefs, querAviso, juntarNomes } = require("../lib/notificacoes");

test("normalizarTagsSeguidas limpa, coloca # e tira repetidas", () => {
    assert.deepEqual(normalizarTagsSeguidas([" gupju0l2", "#GUPJU0L2", "#ab", "!!", null]), ["#GUPJU0L2"]);
});

test("normalizarTagsSeguidas aceita no máximo 10 contas", () => {
    const tags = Array.from({ length: 15 }, (_, i) => `#AAA${i}`);
    assert.equal(normalizarTagsSeguidas(tags).length, 10);
});

test("normalizarTagsSeguidas com algo que não é lista", () => {
    assert.deepEqual(normalizarTagsSeguidas("#GUPJU0L2"), []);
});

test("normalizarPrefs: sem preferência é tudo ligado", () => {
    assert.deepEqual(normalizarPrefs(null), { pendente: true, resumo: true, sequencia: true, cla: true });
    assert.deepEqual(normalizarPrefs({ resumo: false, outro: false }), { pendente: true, resumo: false, sequencia: true, cla: true });
});

test("querAviso só bloqueia o que foi desligado", () => {
    assert.equal(querAviso({}, "cla"), true);
    assert.equal(querAviso({ prefs: { cla: false } }, "cla"), false);
    assert.equal(querAviso({ prefs: { cla: false } }, "resumo"), true);
});

test("juntarNomes monta a frase em português", () => {
    assert.equal(juntarNomes([]), "");
    assert.equal(juntarNomes(["Ana"]), "Ana");
    assert.equal(juntarNomes(["Ana", "Bia"]), "Ana e Bia");
    assert.equal(juntarNomes(["Ana", "Bia", "Caio"]), "Ana, Bia e Caio");
});
