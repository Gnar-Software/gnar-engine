export const authorise = {

    /**
     * Authorise get single OAuth transaction, the user must be signed in to the portal.
     * An MCP auth token is never accepted, so an MCP client cannot approve another client.
     */
    getSingleTransaction: async (request, reply) => {
        if (!request.user || request.user.isMcp) {
            return reply.code(401).send({ error: 'not authenticated' });
        }
    },

    /**
     * Authorise complete OAuth transaction, the user must be signed in to the portal.
     * An MCP auth token is never accepted, so an MCP client cannot approve another client.
     */
    completeTransaction: async (request, reply) => {
        if (!request.user || request.user.isMcp) {
            return reply.code(401).send({ error: 'not authenticated' });
        }
    }
}
