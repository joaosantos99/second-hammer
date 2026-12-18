const { notify } = require('./notifications.service');

// Traduz cada evento de domínio nas notificações correspondentes (RF17).

function onUserRegistered({ userId, name }, event) {
  return notify(event.id, userId, {
    type: 'welcome',
    title: 'Bem-vindo à SecondHammer',
    message: `Olá ${name}, a tua conta foi criada. Boas licitações!`,
  });
}

function onAuctionCreated({ auctionId, sellerId, startingPrice }, event) {
  return notify(event.id, sellerId, {
    type: 'auction_created',
    title: 'Leilão criado',
    message: `O teu leilão está ativo, com um preço base de ${startingPrice.toFixed(2)} €.`,
    data: { auctionId },
  });
}

function onBidPlaced({ auctionId, amount, previousBidderId }, event) {
  return notify(event.id, previousBidderId, {
    type: 'outbid',
    title: 'Foste ultrapassado',
    message: `Alguém licitou ${amount.toFixed(2)} € num leilão em que participas.`,
    data: { auctionId, amount },
  });
}

async function onAuctionClosed({ auctionId, sellerId, winnerId, finalPrice, watcherIds = [] }, event) {
  const tasks = [];
  if (winnerId) {
    tasks.push(
      notify(event.id, winnerId, {
        type: 'auction_won',
        title: 'Ganhaste o leilão!',
        message: `Ganhaste com ${finalPrice.toFixed(2)} €. Tens 48 horas para pagar a encomenda.`,
        data: { auctionId, finalPrice },
      }),
      notify(event.id, sellerId, {
        type: 'item_sold',
        title: 'Artigo vendido',
        message: `O teu leilão terminou com uma licitação de ${finalPrice.toFixed(2)} €.`,
        data: { auctionId, finalPrice },
      }),
    );
  } else {
    tasks.push(
      notify(event.id, sellerId, {
        type: 'auction_ended',
        title: 'Leilão terminado sem licitações',
        message: 'O artigo voltou a ficar disponível e pode ser leiloado de novo.',
        data: { auctionId },
      }),
    );
  }
  for (const watcherId of watcherIds.filter((id) => id !== winnerId && id !== sellerId)) {
    tasks.push(
      notify(event.id, watcherId, {
        type: 'auction_ended',
        title: 'Um leilão que segues terminou',
        message: 'Consulta o resultado do leilão.',
        data: { auctionId },
      }),
    );
  }
  await Promise.all(tasks);
}

async function onAuctionCancelled({ auctionId, watcherIds = [] }, event) {
  await Promise.all(
    watcherIds.map((watcherId) =>
      notify(event.id, watcherId, {
        type: 'auction_cancelled',
        title: 'Leilão cancelado',
        message: 'Um leilão que seguias foi cancelado pelo vendedor.',
        data: { auctionId },
      }),
    ),
  );
}

function onPaymentCompleted({ orderId, sellerId, amount }, event) {
  return notify(event.id, sellerId, {
    type: 'payment_received',
    title: 'Pagamento recebido',
    message: `A encomenda #${orderId} foi paga (${amount.toFixed(2)} €). Já podes enviar o artigo.`,
    data: { orderId, amount },
  });
}

async function onOrderExpired({ orderId, buyerId, sellerId }, event) {
  await Promise.all([
    notify(event.id, buyerId, {
      type: 'order_expired',
      title: 'Encomenda expirada',
      message: `O prazo para pagar a encomenda #${orderId} terminou.`,
      data: { orderId },
    }),
    notify(event.id, sellerId, {
      type: 'order_expired',
      title: 'Encomenda não paga',
      message: `O comprador não pagou a encomenda #${orderId} dentro do prazo. O artigo pode ser leiloado de novo.`,
      data: { orderId },
    }),
  ]);
}

async function onOrderCancelled({ orderId, buyerId, sellerId }, event) {
  await Promise.all([
    notify(event.id, buyerId, {
      type: 'order_cancelled',
      title: 'Encomenda anulada',
      message: `A encomenda #${orderId} foi anulada por um administrador.`,
      data: { orderId },
    }),
    notify(event.id, sellerId, {
      type: 'order_cancelled',
      title: 'Encomenda anulada',
      message: `A encomenda #${orderId} foi anulada. O artigo pode ser leiloado de novo.`,
      data: { orderId },
    }),
  ]);
}

module.exports = {
  onUserRegistered,
  onAuctionCreated,
  onOrderCancelled,
  onBidPlaced,
  onAuctionClosed,
  onAuctionCancelled,
  onPaymentCompleted,
  onOrderExpired,
};
