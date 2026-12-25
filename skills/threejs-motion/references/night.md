# Night or evening on a word

The stage goes back to its normal light before every sub-frame. So set the full value each time and do not count on the
last one. The first number of each `lerp` is the normal light of the stage.

```js
// in update(t)
const night = smooth(span(t, cue('night') - 0.3, cue('night') + 0.4));
stage.keyLight.intensity = lerp(2.9, 0.25, night);
stage.skyLight.intensity = lerp(0.55, 0.2, night);
stage.scene.environmentIntensity = lerp(0.26, 0.08, night);
stage.sky.top.lerp(new THREE.Color('#0c1830'), night);
stage.sky.bottom.lerp(new THREE.Color('#22304a'), night);
stage.scene.fog.color.copy(stage.sky.bottom);
```

Change light only while your scene is visible (`if (!visible) return;` comes first), or you darken the scenes around it.

In this night the shadows are faint, so give the scene a lamp of its own when something has to stand out.

An evening, for a warm ending. The sun goes down to one side, so the shadows grow long:

```js
// in update(t)
const evening = smooth(span(t, cue('evening') - 0.3, cue('evening') + 0.9));
stage.light.direction.lerp(new THREE.Vector3(-9, 7, 6.5), evening); // from the subject to the sun
stage.keyLight.color.lerp(new THREE.Color('#ffbf7a'), evening);
stage.sky.top.lerp(new THREE.Color('#4a78c2'), evening);
stage.sky.bottom.lerp(new THREE.Color('#ffd3a0'), evening);
stage.scene.fog.color.copy(stage.sky.bottom);
```

In the yard, these lines come after `yard.update(t, stage)`, which sets the sky of the day. For another mood, change the
numbers and look at a frame before, during and after the change.
