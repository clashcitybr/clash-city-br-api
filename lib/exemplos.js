// ============================================================
// DADOS DE EXEMPLO (para desenvolver sem a Supercell)
//
// Tudo o que é criado tem marca própria, para o "limpar" apagar só isso:
// - tags de jogador começam com #EXEMPLO (letras que não existem em
//   tags reais da Supercell, então nunca batem com um jogador de verdade)
// - os outros ids (ataques, mês do histórico, convocação) começam com "exemplo-"
//
// E nada disso roda fora de um banco local: bancoEhLocal() recusa
// qualquer DATABASE_URL que não aponte para a própria máquina.
// ============================================================
const { montarSnapshot } = require("./temporadas");

const PREFIXO = "exemplo-";
const PREFIXO_TAG = "#EXEMPLO";
const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "mongo"]);

// { ok: true } ou { ok: false, motivo }
function bancoEhLocal(url) {
    const texto = String(url || "").trim();
    if (!texto) return { ok: false, motivo: "DATABASE_URL vazia." };
    const m = texto.match(/^mongodb:\/\/(?:[^@/]*@)?([^/?]+)/i);
    if (!m) return { ok: false, motivo: "Só aceito mongodb:// apontando para a sua máquina (mongodb+srv é sempre banco na nuvem)." };
    const hosts = m[1].split(",").map(h => h.trim().toLowerCase().replace(/:\d+$/, ""));
    const fora = hosts.filter(h => !HOSTS_LOCAIS.has(h));
    if (fora.length) return { ok: false, motivo: `O banco não é local (${fora.join(", ")}).` };
    return { ok: true };
}

const somar = (lista, campo) => (lista || []).reduce((n, a) => n + (a[campo] || 0), 0);

// Recebe uma guerra no formato da Supercell (o mesmo da "foto da guerra",
// ultima-guerra.json) e devolve o que vai para o banco.
function montarExemplos(guerra) {
    if (!guerra?.clan?.members?.length) throw new Error("O arquivo não parece uma guerra da Supercell (falta clan.members).");
    const warId = guerra.preparationStartTime || "20260101T000000.000Z";

    // Tags dos nossos membros viram #EXEMPLO1, #EXEMPLO2, ...
    const novaTag = new Map();
    [...guerra.clan.members]
        .sort((a, b) => (a.mapPosition || 0) - (b.mapPosition || 0))
        .forEach((m, i) => novaTag.set(m.tag, `${PREFIXO_TAG}${i + 1}`));
    const trocar = t => novaTag.get(t) || t;

    const copia = JSON.parse(JSON.stringify(guerra));
    for (const m of copia.clan.members) m.tag = trocar(m.tag);
    for (const m of copia.opponent?.members || []) {
        for (const a of m.attacks || []) a.defenderTag = trocar(a.defenderTag);
    }

    const membros = copia.clan.members.map(m => ({
        tag: m.tag,
        nome: m.name,
        cv: m.townhallLevel,
        status: "titular",
        totalEstrelas: somar(m.attacks, "stars"),
        totalDestruicao: Math.round(somar(m.attacks, "destructionPercentage")),
        guerras: 1,
        guerrasIds: [`${PREFIXO}${warId}`]
    }));

    const ataques = copia.clan.members.flatMap(m => (m.attacks || []).map(a => ({
        idAtaque: `${PREFIXO}${m.tag}_${warId}_${a.order}`,
        tagJogador: m.tag,
        warId: `${PREFIXO}${warId}`,
        estrelas: a.stars,
        destruicao: a.destructionPercentage
    })));

    const mesGuerra = `${warId.slice(0, 4)}-${warId.slice(4, 6)}`;
    const temporada = { mes: `${PREFIXO}${mesGuerra}`, snapshot: montarSnapshot(membros) };
    const convocacao = { cla: `${PREFIXO}principal`, tamanho: 15, membros: membros.slice(0, 15).map(m => m.tag) };

    return { guerra: copia, membros, ataques, temporada, convocacao };
}

// Grava no banco. Pode rodar de novo: atualiza em vez de duplicar.
async function carregarExemplos(prisma, guerra) {
    const ex = montarExemplos(guerra);
    for (const m of ex.membros) {
        await prisma.membro.upsert({ where: { tag: m.tag }, update: m, create: m });
    }
    for (const a of ex.ataques) {
        await prisma.ataqueRegistrado.upsert({ where: { idAtaque: a.idAtaque }, update: a, create: a });
    }
    await prisma.temporada.upsert({
        where: { mes: ex.temporada.mes }, update: { snapshot: ex.temporada.snapshot }, create: ex.temporada
    });
    await prisma.convocacaoCWL.upsert({
        where: { cla: ex.convocacao.cla }, update: ex.convocacao, create: ex.convocacao
    });
    return { membros: ex.membros.length, ataques: ex.ataques.length, mes: ex.temporada.mes };
}

// Apaga SÓ o que tem a marca de exemplo.
async function limparExemplos(prisma) {
    const r = {};
    r.membros = (await prisma.membro.deleteMany({ where: { tag: { startsWith: PREFIXO_TAG } } })).count;
    r.ataques = (await prisma.ataqueRegistrado.deleteMany({ where: { idAtaque: { startsWith: PREFIXO } } })).count;
    r.temporadas = (await prisma.temporada.deleteMany({ where: { mes: { startsWith: PREFIXO } } })).count;
    r.versoes = (await prisma.temporadaVersao.deleteMany({ where: { mes: { startsWith: PREFIXO } } })).count;
    r.convocacoes = (await prisma.convocacaoCWL.deleteMany({ where: { cla: { startsWith: PREFIXO } } })).count;
    return r;
}

module.exports = { PREFIXO, PREFIXO_TAG, bancoEhLocal, montarExemplos, carregarExemplos, limparExemplos };
