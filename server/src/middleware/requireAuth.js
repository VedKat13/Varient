import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../config/auth.js';

export async function requireAuth(request, response, next) {
  const result = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

  if (!result?.session || !result?.user) {
    response.status(401).json({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Authentication required.',
      },
    });
    return;
  }

  request.user = result.user;
  request.session = result.session;
  next();
}
