export const coffeeBrown = '#795332';

export const statuses = [
  { value: 'received', label: 'Received', color: 'gray' },
  { value: 'preparing', label: 'Preparing', color: 'orange' },
  { value: 'ready', label: 'Ready', color: 'green' },
  { value: 'picked-up', label: 'Picked up', color: 'blue' },
  { value: 'cancelled', label: 'Cancelled', color: 'red' },
];

const flow = ['received', 'preparing', 'ready', 'picked-up'];

export function canEditOrderDetails(order) {
  return flow.includes(order?.status) && !order.isCompleted;
}

const actionLabelOf = (value) => value === 'ready'
  ? 'Ready (optional photo)'
  : statuses.find((option) => option.value === value)?.label ?? value;

// Buttons for moving an order one step back or forward, or cancelling it.
export function actionsFor(order) {
  if (order.isCompleted) return [];
  const { status } = order;
  if (status === 'cancelled') return [{ status: 'received', label: 'Reopen', variant: 'default' }];
  const index = flow.indexOf(status);
  const actions = [];
  if (index > 0) {
    const previous = flow[index - 1];
    const keepPhoto = previous === 'ready' && !!order.photoId;
    actions.push({
      status: previous, label: `← ${keepPhoto ? 'Ready (keep photo)' : actionLabelOf(previous)}`, variant: 'default', keepPhoto,
    });
  }
  if (index >= 0 && index < flow.length - 1) {
    actions.push({ status: flow[index + 1], label: `${actionLabelOf(flow[index + 1])} →`, variant: 'filled', color: coffeeBrown });
  }
  actions.push({ status: 'cancelled', label: 'Cancel', variant: 'light', color: 'red' });
  return actions;
}
