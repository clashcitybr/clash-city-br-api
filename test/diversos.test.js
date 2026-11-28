const { test } = require("node:test");
const assert = require("node:assert/strict");
const { traduzirLigaGuerra } = require("../lib/clas");
const { mesAtualTexto, hojeBR } = require("../lib/datas");
const { autenticarAdmin } = require("../lib/admin");

test("traduzirLigaGuerra", () => {
    assert.equal(traduzirLigaGuerra("Crystal League II"), "Cristal 2");
    assert.equal(traduzirLigaGuerra("Champion League I"), "Campeão 1");
    assert.equal(traduzirLigaGuerra("Master League"), "Mestre");
    assert.equal(traduzirLigaGuerra("Unranked"), null);
    assert.equal(traduzirLigaGuerra(undefined), null);
    assert.equal(traduzirLigaGuerra("Liga Nova"), "Liga Nova");
});

test("mesAtualTexto usa AAAA-MM", () => {
    assert.equal(mesAtualTexto(new Date(2026, 0, 15)), "2026-01");
    assert.equal(mesAtualTexto(new Date(2026, 10, 30)), "2026-11");
});

test("hojeBR usa o horário de Brasília", () => {
    // 02:00 UTC do dia 1º ainda é dia 30 à noite em Brasília (UTC-3)
    assert.equal(hojeBR(new Date("2026-12-01T02:00:00Z")), "2026-11-30");
    assert.equal(hojeBR(new Date("2026-12-01T12:00:00Z")), "2026-12-01");
});

function respostaFalsa() {
    return {
        codigo: null, corpo: null,
        status(c) { this.codigo = c; return this; },
        json(b) { this.corpo = b; return this; }
    };
}

test("autenticarAdmin bloqueia sem a chave certa e libera com ela", (t) => {
    const anterior = process.env.ADMIN_KEY;
    process.env.ADMIN_KEY = "segredo-de-teste";
    t.after(() => { process.env.ADMIN_KEY = anterior; if (anterior === undefined) delete process.env.ADMIN_KEY; });

    for (const headers of [{}, { "x-admin-key": "errada" }]) {
        const res = respostaFalsa();
        let passou = false;
        autenticarAdmin({ headers }, res, () => { passou = true; });
        assert.equal(passou, false);
        assert.equal(res.codigo, 401);
    }

    let passou = false;
    autenticarAdmin({ headers: { "x-admin-key": "segredo-de-teste" } }, respostaFalsa(), () => { passou = true; });
    assert.equal(passou, true);
});

test("autenticarAdmin não libera quando ADMIN_KEY não está configurada", (t) => {
    const anterior = process.env.ADMIN_KEY;
    delete process.env.ADMIN_KEY;
    t.after(() => { if (anterior !== undefined) process.env.ADMIN_KEY = anterior; });
    const res = respostaFalsa();
    let passou = false;
    autenticarAdmin({ headers: {} }, res, () => { passou = true; });
    assert.equal(passou, false);
});
