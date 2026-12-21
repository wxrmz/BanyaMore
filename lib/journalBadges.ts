export const hasKitchenOrder = (card: { services: Array<{ kind: string }> }) => card.services.some((item) => item.kind === 'kitchen');
