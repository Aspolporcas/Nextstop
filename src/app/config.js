// Ajustes rápidos do app.
export const CONFIG = {
  // Número do WhatsApp que recebe as reservas, só dígitos com DDI e DDD (ex.: '5511999999999').
  // Vazio: o botão "Reservar" abre o WhatsApp com a mensagem pronta e a pessoa escolhe o contato.
  whatsapp: '',
  // Texto da mensagem de reserva. {lugar} e {pessoas} são trocados pelo lugar escolhido.
  mensagem: 'Olá! Quero reservar {lugar} (até {pessoas} pessoas) na Vila JK.',
};
