// ============================================================
// FECHAMENTO DE TEMPORADA (com versões e cópia dos membros)
//
// Regras:
// - Cada fechamento grava uma VERSÃO nova do mês (TemporadaVersao).
//   Nenhuma versão é apagada ou alterada depois de salva.
// - Antes de zerar os membros, uma cópia completa deles é guardada
//   (CopiaMembros). Se algo der errado, dá para refazer a partir dela.
// - A tabela Temporada continua sendo a que o site lê (/historico):
//   ela sempre mostra a versão mais recente do mês.
//
// As funções recebem o `prisma` como parâmetro para os testes
// poderem usar um banco falso em memória (test/temporadas.test.js).
// ============================================================
const { ordenarRanking } = require("./ranking");

const FUSO = "America/Sao_Paulo";

// Mês anterior (AAAA-MM) pelo calendário de Brasília, seja qual for o
// fuso da VM. Ex.: 01/12 00:05 em Brasília -> "2026-11".
function mesAnteriorBR(agora = new Date()) {
    const [ano, mes] = agora.toLocaleDateString("sv-SE", { timeZone: FUSO }).split("-").map(Number);
    const anoAnt = mes === 1 ? ano - 1 : ano;
    const mesAnt = mes === 1 ? 12 : mes - 1;
    return `${anoAnt}-${String(mesAnt).padStart(2, "0")}`;
}

// Ranking do mês: só entra quem participou de pelo menos uma guerra.
function montarSnapshot(membros) {
    return ordenarRanking((membros || []).filter(m => m.guerras > 0).map(m => ({
        tag: m.tag,
        nome: m.nome,
        cv: m.cv,
        status: m.status,
        totalEstrelas: m.totalEstrelas,
        totalDestruicao: m.totalDestruicao,
        guerras: m.guerras,
        mediaEstrelas: m.guerras > 0 ? parseFloat((m.totalEstrelas / m.guerras).toFixed(2)) : 0,
        mediaPorcentagem: m.guerras > 0 ? parseFloat(((m.totalDestruicao / m.guerras) / 2).toFixed(2)) : 0
    })));
}

// Próximo número de versão do mês. Se o mês foi arquivado antes de
// existir o versionamento, a temporada antiga vira a versão 1 primeiro.
async function proximaVersao(prisma, mes, existente, origem) {
    const versoes = await prisma.temporadaVersao.findMany({ where: { mes } });
    let maior = versoes.reduce((n, v) => Math.max(n, v.versao), 0);
    if (existente && maior === 0) {
        await prisma.temporadaVersao.create({
            data: {
                mes, versao: 1, snapshot: existente.snapshot, origem,
                motivo: "versão salva antes do versionamento existir"
            }
        });
        maior = 1;
    }
    return maior + 1;
}

// Fecha o mês anterior. Devolve { status, corpo } (status HTTP).
async function fecharTemporada(prisma, { agora = new Date(), forcar = false, origem = "admin", log = console.log } = {}) {
    const membros = await prisma.membro.findMany({ orderBy: { totalEstrelas: "desc" } });
    if (membros.length === 0) {
        return { status: 400, corpo: { mensagem: "Nenhum membro encontrado para arquivar." } };
    }

    const mes = mesAnteriorBR(agora);
    const existente = await prisma.temporada.findUnique({ where: { mes } });
    if (existente && !forcar) {
        return {
            status: 409,
            corpo: { erro: `Temporada ${mes} já foi arquivada. Use ?forcar=1 para salvar uma versão nova (a atual continua guardada).` }
        };
    }

    const snapshot = montarSnapshot(membros);
    if (snapshot.length === 0) {
        // Ex.: rodar de novo depois de já ter zerado. Arquivar isso apagaria o mês.
        return {
            status: 400,
            corpo: { erro: `Ninguém tem guerra registrada agora. Nada foi arquivado nem zerado (o mês ${mes} ficaria vazio).` }
        };
    }

    // 1) Cópia dos membros ANTES de qualquer mudança
    const copia = await prisma.copiaMembros.create({
        data: { motivo: `fechar-temporada ${mes}`, origem, membros }
    });

    // 2) Versão nova do mês (nunca sobrescreve uma versão salva)
    const versao = await proximaVersao(prisma, mes, existente, origem);
    await prisma.temporadaVersao.create({
        data: {
            mes, versao, snapshot, origem, copiaMembrosId: copia.id,
            motivo: existente ? "fechamento refeito (forcar=1)" : "fechamento do mês"
        }
    });

    // 3) Atualiza o que o site mostra (sempre a versão mais nova)
    await prisma.temporada.upsert({ where: { mes }, update: { snapshot }, create: { mes, snapshot } });

    // 4) Só agora zera o mês novo
    await prisma.membro.updateMany({ data: { totalEstrelas: 0, totalDestruicao: 0, guerras: 0, guerrasIds: [] } });
    await prisma.ataqueAnunciado.deleteMany({});
    await prisma.ataqueBagreAnunciado.deleteMany({});

    log(`[TEMPORADA] Mês ${mes} arquivado como versão ${versao} com ${snapshot.length} participantes (cópia dos membros: ${copia.id}).`);
    return {
        status: 200,
        corpo: { mensagem: `Temporada ${mes} arquivada com sucesso! (versão ${versao})`, mes, versao, membrosArquivados: snapshot.length, copiaMembrosId: copia.id }
    };
}

// Lista as versões de um mês (sem o ranking inteiro, só o resumo)
async function listarVersoes(prisma, mes) {
    const versoes = await prisma.temporadaVersao.findMany({ where: { mes } });
    return versoes
        .sort((a, b) => a.versao - b.versao)
        .map(v => ({
            versao: v.versao, criadoEm: v.criadoEm, origem: v.origem, motivo: v.motivo,
            participantes: Array.isArray(v.snapshot) ? v.snapshot.length : 0,
            copiaMembrosId: v.copiaMembrosId || null
        }));
}

// Volta o site para uma versão antiga. Não apaga nada: a restauração
// vira mais uma versão (cópia da escolhida).
async function restaurarVersao(prisma, mes, versao, { origem = "admin" } = {}) {
    const versoes = await prisma.temporadaVersao.findMany({ where: { mes } });
    const escolhida = versoes.find(v => v.versao === versao);
    if (!escolhida) return { status: 404, corpo: { erro: `Versão ${versao} de ${mes} não encontrada.` } };

    const nova = versoes.reduce((n, v) => Math.max(n, v.versao), 0) + 1;
    await prisma.temporadaVersao.create({
        data: { mes, versao: nova, snapshot: escolhida.snapshot, origem, motivo: `restaurada da versão ${versao}` }
    });
    await prisma.temporada.upsert({
        where: { mes }, update: { snapshot: escolhida.snapshot }, create: { mes, snapshot: escolhida.snapshot }
    });
    return { status: 200, corpo: { mensagem: `Temporada ${mes} voltou para o conteúdo da versão ${versao} (salvo como versão ${nova}).`, versao: nova } };
}

module.exports = { mesAnteriorBR, montarSnapshot, fecharTemporada, listarVersoes, restaurarVersao };
