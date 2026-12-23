// Each editor document may have one visible utility per edge. Hiding preserves its session.
const owners = new WeakMap<Document, Map<string, () => void>>();
export function claimDrawer(doc: Document, edge: string, hide: () => void) {
    let slots = owners.get(doc);
    if (!slots) owners.set(doc, slots = new Map());
    const previous = slots.get(edge);
    slots.set(edge, hide);
    if (previous !== hide) previous?.();
    return () => {
        if (slots.get(edge) === hide) slots.delete(edge);
    };
}
