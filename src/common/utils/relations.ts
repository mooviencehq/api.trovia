/**
 * TypeORM 1.x only accepts relations as a nested object. This turns the
 * dotted path lists used across the services, e.g. ['job', 'job.category'],
 * into { job: { category: true } }.
 */
export function relationsOf(paths: readonly string[]): any {
  const tree: Record<string, any> = {};
  for (const path of paths) {
    let node = tree;
    const parts = path.split('.');
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        if (node[part] === undefined) node[part] = true;
      } else {
        if (node[part] === undefined || node[part] === true) node[part] = {};
        node = node[part];
      }
    });
  }
  return tree;
}
