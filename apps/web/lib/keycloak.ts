import Keycloak from 'keycloak-js';

export function createKeycloakClient() {
  const url = process.env.NEXT_PUBLIC_KEYCLOAK_URL;
  const realm = process.env.NEXT_PUBLIC_KEYCLOAK_REALM;
  const clientId = process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID;

  if (!url || !realm || !clientId) {
    throw new Error('Missing NEXT_PUBLIC_KEYCLOAK_* configuration. Check the root .env file.');
  }

  return new Keycloak({ url, realm, clientId });
}
