const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validarExercito, texto } = require("../lib/ataques");

const LINK = "https://link.clashofclans.com/pt?action=CopyArmy&army=u10x0-5x23";

test("aceita um exército válido e limpa os campos", () => {
    const { erro, exercito } = validarExercito({ cv: "16", nome: "  Hidra  ", link: LINK, dificuldade: "dificil", video: "https://youtu.be/abc" });
    assert.equal(erro, undefined);
    assert.deepEqual(exercito, { cv: 16, nome: "Hidra", link: LINK, dificuldade: "dificil", composicao: "", dica: "", video: "https://youtu.be/abc" });
});

test("dificuldade desconhecida vira 'medio'", () => {
    assert.equal(validarExercito({ cv: 15, nome: "X", link: LINK, dificuldade: "insano" }).exercito.dificuldade, "medio");
});

test("recusa CV fora do intervalo", () => {
    assert.equal(validarExercito({ cv: 0, nome: "X", link: LINK }).erro, "Escolha o Centro de Vila.");
    assert.equal(validarExercito({ cv: "abc", nome: "X", link: LINK }).erro, "Escolha o Centro de Vila.");
});

test("recusa sem nome", () => {
    assert.equal(validarExercito({ cv: 15, nome: "   ", link: LINK }).erro, "Dê um nome para o ataque.");
});

test("só aceita o link oficial de copiar exército", () => {
    assert.match(validarExercito({ cv: 15, nome: "X", link: "https://site-falso.com/?action=CopyArmy&army=1" }).erro, /link precisa/);
});

test("vídeo só do YouTube ou Instagram", () => {
    assert.match(validarExercito({ cv: 15, nome: "X", link: LINK, video: "https://tiktok.com/v/1" }).erro, /vídeo precisa/);
    assert.equal(validarExercito({ cv: 15, nome: "X", link: LINK, video: "https://www.instagram.com/reel/1" }).erro, undefined);
});

test("aguenta corpo vazio", () => {
    assert.equal(validarExercito(undefined).erro, "Escolha o Centro de Vila.");
});

test("texto corta no tamanho máximo", () => {
    assert.equal(texto("  abcdef ", 3), "abc");
    assert.equal(texto(null, 5), "");
});
