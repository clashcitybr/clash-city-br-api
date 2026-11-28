// ============================================================
// MIDDLEWARE DE AUTENTICAÇÃO ADMIN
// Rotas de escrita exigem o cabeçalho x-admin-key igual à variável
// de ambiente ADMIN_KEY.
// ============================================================
const autenticarAdmin = (req, res, next) => {
    const senha = req.headers['x-admin-key'];
    if (!senha || senha !== process.env.ADMIN_KEY) {
        return res.status(401).json({ erro: "Não autorizado. Chave admin inválida." });
    }
    next();
};

module.exports = { autenticarAdmin };
