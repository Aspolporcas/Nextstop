// Ajustes rápidos do app.
export const CONFIG = {
  // Botão "Reservar" (no painel do lugar e na vista 360°). Desligado por enquanto: o mapa serve só para ver os espaços,
  // e a reserva é combinada fora dele. Para voltar, troque para true (ele usa o WhatsApp e a mensagem abaixo).
  reservar: false,
  // Número do WhatsApp que recebe as reservas, só dígitos com DDI e DDD (ex.: '5511999999999').
  // Vazio: o botão "Reservar" abre o WhatsApp com a mensagem pronta e a pessoa escolhe o contato.
  whatsapp: '',
  // Texto da mensagem de reserva. {lugar} e {pessoas} são trocados pelo lugar escolhido.
  mensagem: 'Olá! Quero reservar {lugar} (até {pessoas} pessoas) na Vila JK.',
};
