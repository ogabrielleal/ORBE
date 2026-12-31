/** Messages that ship with the system. A template registered in Tecnologia with the same code replaces them. */
export const builtInMail: Record<string, {subject: string; body: string}> = {
  // Says only that there is something new. Names, companies and documents stay in the portal, behind the sign-in.
  PORTAL_DIGEST: {
    subject: 'Há novidades no portal do cliente',
    body: '<p>Olá,</p><p>{{news}} no portal de {{office}}.</p><p><a href="{{link}}">Abrir o portal</a></p><p>Por segurança, os detalhes aparecem só depois de entrar. Para parar de receber, desligue os avisos no Início do portal.</p>'
  },
  PORTAL_TEAM_DIGEST: {
    subject: 'Há solicitações de clientes para ver',
    body: '<p>Olá,</p><p>{{news}} em {{office}}.</p><p><a href="{{link}}">Abrir o Atendimento ao cliente</a></p><p>Por segurança, os detalhes aparecem só depois de entrar. Para parar de receber, desligue os seus avisos em Avisos e calendário.</p>'
  }
};
