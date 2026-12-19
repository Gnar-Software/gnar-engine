import { config } from '../config.js';

export const authorise = {

    /**
     * Authorise use of the MCP server
     *
     * request.user is set from the MCP auth token by the service's onRequest hook (see app.js),
     * a portal session never is. Each tool call is then checked by the command's MCP policy in
     * the owning service.
     */
    canUseMcp: async (request, reply) => {

        // validate origin to prevent DNS rebinding attacks (required by the MCP spec)
        if (request.headers.origin && !config.http.allowedOrigins.includes(request.headers.origin)) {
            return reply.code(403).send({ error: 'origin not allowed' });
        }

        // tell the client where to sign in
        if (!request.user?.isMcp) {
            return reply.code(401)
                .header('WWW-Authenticate', `Bearer resource_metadata="${config.mcp.oauth.publicUrl}/.well-known/oauth-protected-resource/mcp", scope="mcp"`)
                .send({ error: 'not authenticated' });
        }
    }
}
