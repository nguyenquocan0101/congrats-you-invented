# A person: "you"

`createPerson` in `starter/lib/person.js` makes a friendly toy person who walks, bends, takes things and shows a mood.
They face +Z, their own left is +X, and the origin is on the ground between the feet. 1 unit = 100 mm.

## Do you need one?

Often not. In the film of the starter nobody is seen: the mug and the hose move by themselves, and "you" is the viewer.
That is less work, and nothing stands in front of the invention. Show a person when the story is about them: somebody is
chased by crows, carries water up a hill, is afraid, or gets the prize at the end.

One person is enough, in the same clothes in every scene. The face is seen best from the front, up to a third of the
picture; hands and feet are simple, so do not go closer to them.

## Colours and size

```js
// once
const farmer = createPerson({ shirt: '#c8322a', plaid: true, hat: true });
const neighbour = createPerson({ skin: '#8a5636', hair: '#1d1512', shirt: '#f0b429', trousers: '#4a4f5c', shoes: '#e8e2d6' });
group.add(farmer.group, neighbour.group);
neighbour.group.position.x = 5;

// in update(t)
farmer.pose({ mood: 1 });
neighbour.pose({ turn: -0.6 }); // looks at the farmer
```

They are 10 high with the straw hat, 9.1 without. In the yard keep scale 1: a hen reaches to their waist, and they look
like the toys around them. Next to things of true size, `group.scale.setScalar(1.7)` makes them a real adult.

## Pose

`pose(p)` remembers nothing: call it in every `update`. Points are in the coordinates of the person, before scale.

| Field | Range | Meaning |
|---|---|---|
| `walk`, `stride` | cycles, 0–1 | place in the walk, size of the steps |
| `left`, `right` | `[x, y, z]` | brings the thing in that hand to this point; left out, the arm hangs at `HAND_REST` |
| `bend` | 0–1 | bends knees and back |
| `turn`, `nod` | −1.2–1.2, −0.5–0.5 | turns the head to their left, moves it down, radians |
| `mood` | −1–1 | unhappy … a wide smile |

Tested:

- proud: `{ mood: 1, nod: -0.15, left: [2.1, 4.4, 0.6], right: [-2.1, 4.4, 0.6] }`
- cheers: `{ mood: 1, left: [1.8, 9.6, 0.4], right: [-1.8, 9.6, 0.4] }`
- sad: `{ mood: -1, nod: 0.3 }`
- picks up with both hands: `{ bend: 1, left: [0.8, 0.4, 2.6], right: [-0.8, 0.4, 2.6] }`
- drinks from a mug: `{ right: [-1, 6.9, 2.1], nod: -0.2 }`
- alive while they stand: `{ turn: 0.1 * Math.sin(t * 1.3), nod: 0.04 * Math.sin(t * 2.1) }`

A hand reaches 3.4 from the shoulder, which is at ±1.05, 6.35: upright about 3 in front, from 4 to 8 high. For a thing
on the ground use `bend: 1`. Farther away, the arm stretches towards the point, but does not get there.

## They walk to a table, take a mug and lift it

```js
// once
const person = createPerson();
const table = createTable(4.6, 4.4, 4);
const mug = createMug();
group.add(person.group, table.group, mug.group);
table.group.position.set(4.2, 0, 0);
const PLACE = new THREE.Vector3(3, 4, -0.3); // the mug on the table
const HANDLE = new THREE.Vector3(0, 0.62, 1); // from there to the middle of its handle, after this turn:
mug.group.rotation.y = -Math.PI / 2; // the handle points to +Z, where the right hand comes from
const FRONT = 2.7; // the person stops this far before the handle

// in update(t)
const take = cue('take'); // the second in which the hand closes
const walk = 0.3 - 2.3 * (1 - span(t, take - 2.6, take - 0.8)) ** 1.5; // ends at 0.3, slower and slower
const stride = 1 - smooth(span(t, take - 0.85, take - 0.6));
person.group.position.x = PLACE.x - FRONT + (walk - 0.3) * PERSON_CYCLE;
person.group.rotation.y = Math.PI / 2; // they look to +X, so their right is +Z
const reach = smooth(span(t, take - 0.6, take));
const lift = smooth(span(t, take + 0.1, take + 0.8));
const [x, y, z] = HAND_REST;
const right = [
  lerp(-x, -0.7, reach),
  lerp(lerp(y, 4.62, reach), 6.2, lift) + 0.8 * Math.sin(Math.PI * reach), // in a bow, over the edge of the table
  lerp(lerp(z, FRONT, reach), 2, lift),
];
const nod = 0.25 * reach * (1 - lift);
person.pose({ walk, stride, right: reach > 0 ? right : undefined, nod, mood: lift });
mug.group.position.copy(PLACE);
if (t >= take) person.hands.right.getWorldPosition(mug.group.position).sub(HANDLE);
```

This takes four seconds, from `take - 2.6` to `take + 1.4`. Camera: `[0, 8, 7.5, 27, 1.2, 4.8, 0, 32]`.

- **Walking:** move the group `PERSON_CYCLE` × `stride` × scale per cycle, 1 to 1.5 cycles per second. Start and stop at
  0.3 or 0.8 of a cycle. There one foot is under the body and the other in the air, so when `stride` goes to 0 it only
  comes down. At any other place both feet slide together.
- **Taking:** bring the hand to the place where the thing already is, then let the thing follow the hand. Compute that
  from `t`, as above; do not hang the thing from one parent to another in the middle of the film.
- **Holding:** `hands.left` and `hands.right` stay upright, so nothing spills. Tilt the mug itself to pour. The hand
  closes around a handle of up to 0.2 radius. A big thing, like a bucket or a box, goes between both hands.
- **Stand far enough away:** the trunk reaches 1.1 to the front, a table begins at 1.5 or later.
- **Look at the sheet** with 10 pictures per second of the moment of taking.
