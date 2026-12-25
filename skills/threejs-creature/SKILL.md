---
name: threejs-creature
description: >-
  Models and animates animals and people entirely in three.js code, without Blender or model files. Comes with a
  finished, posable mud crab, hen, chick, crow that flies, and a toy person who walks, bends, takes things and smiles,
  and teaches two ways to build another animal: hard shells in segments (crab, shrimp, turtle, beetle) and a smooth
  body with feathers (hen, duck, parrot, a gull in flight, any bird). Use it for "a 3D crab in three.js", "a chicken in
  code", "a flying bird", "model an animal in code", "make the creature walk", "a 3D person in code", "make the
  character pick up a mug", or in Vietnamese: "dựng con cua 3D", "làm con tôm 3D bằng code", "cho con cua đi, giơ
  càng", "dựng con gà 3D", "làm con vịt bằng code", "gà con uống nước", "làm con quạ bay", "dựng nhân vật người 3D",
  "cho nhân vật cầm đồ", "dựng con vật bằng three.js".
---

# Creatures made in code

The code is not in this skill. It is in the `starter/` folder of the `congrats-you-invented` skill, next to this one
(`../congrats-you-invented/starter/`). If you installed only this skill, get it from
<https://github.com/nguyenquocan0101/congrats-you-invented>.

All sizes are in units: 1 unit = 100 mm. Animals and people face +Z, their own left is +X, and their origin is on the
ground.

## Which way

| You need | Take | Read |
|---|---|---|
| a crab | `createCrab` in `lib/crab.js`, as it is | [references/crab.md](references/crab.md) |
| a hen or a chick | `createHen`, `createChick` in `lib/hen.js`, as they are | [references/feathers.md](references/feathers.md) |
| a crow, standing, pecking or flying | `createCrow`, `flightPath` in `lib/crow.js`, as they are | [references/feathers.md](references/feathers.md) |
| a person: "you", a farmer | `createPerson` in `lib/person.js`, with your colours | [references/person.md](references/person.md) |
| another animal with a hard shell: shrimp, turtle, beetle | **segments**: one rigid bone per hard part, `lib/creature.js` | [references/new-animal.md](references/new-animal.md) |
| another bird: duck, parrot, sparrow, a gull in flight | **plumage**: a smooth body, one petal copied over it, a soft neck, `lib/hen.js`; open wings from `lib/crow.js` | [references/feathers.md](references/feathers.md) |

Ask what the viewer sees moving. Stiff parts that turn in joints are segments. A surface that bends without a joint, or
one that is covered with something, is plumage.

**Neither way covers these; we have not built them.** What we would try first:

- **Short fur, small round animal (mouse, hamster):** the down of the chick, `addDown` in `hen.js`, in another colour.
  Long fur in a close-up will not look right.
- **Fish, snake, worm:** one tube that is computed again in every pose, like `createNeck` without its feathers.
- **Four-legged animals with soft shoulders (dog, cow):** a rigged glTF model from elsewhere, if its licence allows
  it. Drawn small or far away, segments may do.
- **A person who looks real, dances or speaks:** a rigged glTF model too. Ours is a toy with one line for a mouth.

## For every animal

### 1. Proportions first

Collect reference photos: from the side, from the front, from above, and one with something of known size. Write the
lengths down: body, each leg segment, neck, head, eye height. People forgive a simple surface; they do not forgive wrong
proportions, and those cannot be repaired with detail.

Block the animal with plain boxes or eggs at these lengths, look at it from four sides next to the photos, and correct
the numbers. Go on when the silhouette alone tells which animal it is.

### 2. Poses

- **`pose(p)` sets everything from `p` and remembers nothing.** Missing fields take their default.
- **Few extreme poses, blended.** Write them down as numbers (the hen's head: standing, drinking, swallowing) and mix.
  The middle of a blend is where parts go through each other, so look at that too.
- **Feet are planted, not animated.** A foot is on the ground for 60 % of a cycle and in the air for 40 %; neighbouring
  legs run half a cycle apart, so the body always has support.
- **Move the body by exactly the distance that a standing foot moves back under it,** or the feet slide. With a stance of
  60 % and a step of 0.4 units, that is 0.4 / 0.6 = 0.67 units per cycle. For slower steps, slow the cycles down.
- **Small steady movement** of head, eyes or claws keeps an animal alive; one that holds still looks like plastic.

### 3. A test page before any scene

Make a page like `crab-test.html`, `hen-test.html`, `crow-test.html` or `person-test.html`: one second per picture, with
every camera angle, every extreme pose and the middle of every blend. Draw it all at once:

```
node tools/render.mjs sheet hen-test.html 0:51:1 cols=10 width=216 samples=4
```

Add a check in numbers, like `check()` in those pages:

- the size of the animal in each pose;
- the lowest point of the feet: on the ground, neither floating nor sunk;
- a standing foot does not move during one cycle of the walk;
- the beak, claw or hand reaches the point that the comment of `pose` promises;
- parts that pass through each other, with the place and the depth.

Look at the sheet and read the numbers after every change. When we first ran these on the hen, the feet were 0.01 too
low and the promised height of the beak was wrong; nobody had seen either in the film.

## Smooth body with plumage

- **The body is a table of ellipses** (`createBodySurface`). Its `pointAt` and `normalAt` say where a feather sits.
- **Every feather is the same petal.** `Plumage` draws all of a part in one mesh; `coverBody` covers a whole body.
- **What bends is filled again in every pose,** from the curve alone: `createNeck`. What does not is filled once.
