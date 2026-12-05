const { notify } = require('./notifications.service');

// Traduz cada evento de domínio nas notificações correspondentes (RF17).

function onUserRegistered({ userId, name }) {
  return notify(userId, {
    type: 'welcome',
    title: 'Bem-vindo à SecondHammer',
    message: `Olá ${name}, a tua conta foi criada. Boas licitações!`,
  });
}

function onBidPlaced({ auctionId, amount, previousBidderId }) {
  return notify(previousBidderId, {
    type: 'outbid',
    title: 'Foste ultrapassado',
    message: `Alguém licitou ${amount.toFixed(2)} € num leilão em que participas.`,
    data: { auctionId, amount },
  });
}

async function onAuctionClosed({ auctionId, sellerId, winnerId, finalPrice, watcherIds = [] }) {
  const tasks = [];
  if (winnerId) {
    tasks.push(
      notify(winnerId, {
        type: 'auction_won',
        title: 'Ganhaste o leilão!',
        message: `Ganhaste com ${finalPrice.toFixed(2)} €. Tens 48 horas para pagar a encomenda.`,
        data: { auctionId, finalPrice },
      }),
      notify(sellerId, {
        type: 'item_sold',
        title: 'Artigo vendido',
        message: `O teu leilão terminou com uma licitação de ${finalPrice.toFixed(2)} €.`,
        data: { auctionId, finalPrice },
      }),
    );
  } else {
    tasks.push(
      notify(sellerId, {
        type: 'auction_ended',
        title: 'Leilão terminado sem licitações',
        message: 'O artigo voltou a ficar disponível e pode ser leiloado de novo.',
        data: { auctionId },
      }),
    );
  }
  for (const watcherId of watcherIds.filter((id) => id !== winnerId && id !== sellerId)) {
    tasks.push(
      notify(watcherId, {
        type: 'auction_ended',
        title: 'Um leilão que segues terminou',
        message: 'Consulta o resultado do leilão.',
        data: { auctionId },
      }),
    );
  }
  await Promise.all(tasks);
}

async function onAuctionCancelled({ auctionId, watcherIds = [] }) {
  await Promise.all(
    watcherIds.map((watcherId) =>
      notify(watcherId, {
        type: 'auction_cancelled',
        title: 'Leilão cancelado',
        message: 'Um leilão que seguias foi cancelado pelo vendedor.',
        data: { auctionId },
      }),
    ),
  );
}

function onPaymentCompleted({ orderId, sellerId, amount }) {
  return notify(sellerId, {
    type: 'payment_received',
    title: 'Pagamento recebido',
    message: `A encomenda #${orderId} foi paga (${amount.toFixed(2)} €). Já podes enviar o artigo.`,
    data: { orderId, amount },
  });
}

async function onOrderExpired({ orderId, buyerId, sellerId }) {
  await Promise.all([
    notify(buyerId, {
      type: 'order_expired',
      title: 'Encomenda expirada',
      message: `O prazo para pagar a encomenda #${orderId} terminou.`,
      data: { orderId },
    }),
    notify(sellerId, {
      type: 'order_expired',
      title: 'Encomenda não paga',
      message: `O comprador não pagou a encomenda #${orderId} dentro do prazo.`,
      data: { orderId },
    }),
  ]);
}

module.exports = {
  onUserRegistered,
  onBidPlaced,
  onAuctionClosed,
  onAuctionCancelled,
  onPaymentCompleted,
  onOrderExpired,
};
