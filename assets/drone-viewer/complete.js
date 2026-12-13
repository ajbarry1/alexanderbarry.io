import * as THREE from 'three';

export function addCompleteParts() {
  const groups = [];
  const finish = (color, roughness = .55, metalness = .15) =>
    new THREE.MeshStandardMaterial({color, roughness, metalness});
  const orange = finish(0xb95610, .32, .58);
  const silver = finish(0xb5bcc1, .32, .64);
  const shaft = finish(0xc6ccd0, .25, .7);
  const copper = finish(0xa65e34, .46, .45);
  const black = finish(0x1c1d1f, .52, .18);
  const fastener = finish(0x26272a, .34, .57);
  const pcb = finish(0x20302b, .72, .04);
  const gold = finish(0xb88b48, .4, .58);
  const glass = finish(0x172d34, .16, .4);
  const propFinish = finish(0x383b40, .48, .07);
  function part(name) {
    const group = new THREE.Group();
    group.name = name;
    groups.push(group);
    return group;
  }
  function mesh(group, geometry, material, x, y, z) {
    geometry.translate(x,y,z);
    geometry.rotateX(-Math.PI/2);
    group.add(new THREE.Mesh(geometry,material));
  }
  function cylinder(group, material, x, y, z, radius, height, upper = radius) {
    const geo = new THREE.CylinderGeometry(upper,radius,height,40);
    geo.rotateX(Math.PI/2);
    mesh(group,geo,material,x,y,z);
  }
  function box(group, material, x, y, z, w, d, h) {
    mesh(group,new THREE.BoxGeometry(w,d,h),material,x,y,z);
  }
  function profile(r, sides) {
    const shape = new THREE.Shape();
    for(let i=0;i<sides;i++) {
      const a=i*2*Math.PI/sides;
      const point=[r*Math.cos(a),r*Math.sin(a)];
      if(i===0) shape.moveTo(...point);
      else shape.lineTo(...point);
    }
    shape.closePath();
    return shape;
  }
  function ring(group, material, x,y,z, outer, sides, depth, holes) {
    const shape=profile(outer,sides);
    for(const [cx,cy,r,n] of holes) {
      const cut=new THREE.Path();
      for(let i=0;i<n;i++) {
        const a=-i*2*Math.PI/n;
        const point=[cx+r*Math.cos(a),cy+r*Math.sin(a)];
        if(i===0) cut.moveTo(...point);
        else cut.lineTo(...point);
      }
      cut.closePath();shape.holes.push(cut);
    }
    mesh(group,new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false}),material,x,y,z);
  }
  const motors=[
    {x:109.078,y:115.622,arm:1,holes:[[101.124,116.478],[108.062,106.177],[110.095,125.068],[117.033,114.767]]},
    {x:-109.079,y:-56.653,arm:4,holes:[[-117.033,-55.797],[-110.095,-66.098],[-108.062,-47.208],[-101.125,-57.509]]},
    {x:109.078,y:-56.653,arm:8,holes:[[99.615,-57.484],[108.379,-48.684],[109.778,-64.622],[118.542,-55.822]]},
    {x:-109.079,y:115.622,arm:9,holes:[[-118.542,114.791],[-109.778,123.592],[-108.379,107.653],[-99.615,116.453]]},
  ];
  function propeller(axis,index){
    const {x,y}=axis;
    const prop=part('Propeller '+(index+1));
    const spin=new THREE.Group();
    spin.position.set(x,0,-y);
    prop.add(spin);
    const handedness=index<2?1:-1;
    const radius=63.5;
    prop.userData.rotor={axis,layer:'propeller',spin,handedness,radius};
    ring(spin,propFinish,0,0,32.4,7.4,56,3.6,[[0,0,1.62,40]]);
    const outline=new THREE.Shape();
    outline.moveTo(5,-3.5);
    outline.bezierCurveTo(22,-9,46,-13,61,-4);
    outline.quadraticCurveTo(63.5,-2.5,63.5,0);
    outline.bezierCurveTo(57,7.5,31,12,16,8.5);
    outline.quadraticCurveTo(9,6.5,5,3.5);
    outline.closePath();
    const master=new THREE.ExtrudeGeometry(outline,{depth:1.45,steps:1,curveSegments:30,bevelEnabled:false});
    const vertices=master.attributes.position;
    for(let i=0;i<vertices.count;i++){
      const radial=vertices.getX(i), chord=vertices.getY(i);
      const scale=Math.min(1,radius/Math.hypot(radial,chord));
      const pitch=THREE.MathUtils.smoothstep(radial,5,25)*(.24-.002*radial);
      vertices.setXYZ(i,radial*scale,chord*scale*handedness,vertices.getZ(i)+pitch*chord);
    }
    master.computeVertexNormals();
    for(let blade=0;blade<3;blade++){
      const geometry=master.clone();
      geometry.rotateZ(index*.33+blade*2*Math.PI/3);
      mesh(spin,geometry,propFinish,0,0,33.5);
    }
    master.dispose();
  }
  motors.forEach((axis,i)=>{
    const {x,y}=axis;
    const motor=part('Motor '+(i+1));
    motor.userData.rotor={axis,layer:'motor'};
    const vents=Array.from({length:4},(_,j)=>[Math.cos(j*Math.PI/2)*7.9,Math.sin(j*Math.PI/2)*7.9,2.65,30]);
    cylinder(motor,orange,x,y,7.15,12.8,2.3,13.5);
    cylinder(motor,silver,x,y,15.1,13.5,13.6);
    cylinder(motor,orange,x,y,23.6,13.5,3.4,12.7);
    ring(motor,orange,x,y,25.3,12.7,64,.9,vents);
    // Recessed vent floors mask the shell immediately below the cap openings.
    for(const [vx,vy,r] of vents) {
      cylinder(motor,black,x+vx,y+vy,25.32,r*.96,.06);
      cylinder(motor,copper,x+vx,y+vy,25.39,r*.55,.08);
    }
    cylinder(motor,orange,x,y,26.65,3.8,.9,3.1);
    cylinder(motor,shaft,x,y,31.6,1.55,9);
    propeller(axis,i);
  });

  const battery=part('Battery pack');
  const batteryStation=35;
  const packOutline=new THREE.Shape();
  packOutline.moveTo(-14.5,-35.5);
  packOutline.lineTo(14.5,-35.5);
  packOutline.lineTo(14.5,35.5);
  packOutline.lineTo(-14.5,35.5);
  packOutline.closePath();
  const pack=new THREE.ExtrudeGeometry(packOutline,{
    depth:31,bevelEnabled:true,bevelThickness:1.5,bevelSize:1.5,bevelSegments:3,
  });
  mesh(battery,pack,finish(0x242628,.44,.03),0,batteryStation,35.5);
  box(battery,black,0,batteryStation,33,26,69,2);
  const wrapMark=finish(0x527c32,.59,.02);
  for(const side of [-1,1]){
    box(battery,wrapMark,side*16.05,batteryStation,61,.15,66,5);
    box(battery,wrapMark,side*16.05,batteryStation,41,.15,66,3);
  }

  // The visible part of the strap wraps over the pack and meets the top plate.
  const strap=new THREE.Shape();
  strap.moveTo(-20.6,32);
  strap.lineTo(-17,65);
  strap.quadraticCurveTo(-16.6,69.3,-12.7,69.3);
  strap.lineTo(12.7,69.3);
  strap.quadraticCurveTo(16.6,69.3,17,65);
  strap.lineTo(20.6,32);
  strap.lineTo(19.4,32);
  strap.lineTo(15.8,64.9);
  strap.quadraticCurveTo(15.5,68.1,12.7,68.1);
  strap.lineTo(-12.7,68.1);
  strap.quadraticCurveTo(-15.5,68.1,-15.8,64.9);
  strap.lineTo(-19.4,32);
  strap.closePath();
  const strapGeometry=new THREE.ExtrudeGeometry(strap,{depth:18,bevelEnabled:false,curveSegments:12});
  strapGeometry.translate(0,0,-batteryStation-9);
  battery.add(new THREE.Mesh(strapGeometry,finish(0x161719,.93,0)));

  const camera=part('Front camera');
  const cameraBoard=new THREE.Shape();
  for(const [i,[x,y]] of [[0,[-6.6,-6.6]],[1,[6.6,-6.6]],[2,[6.6,6.6]],[3,[-6.6,6.6]]]){
    if(i===0) cameraBoard.moveTo(x,y); else cameraBoard.lineTo(x,y);
  }
  cameraBoard.closePath();
  for(const x of [-5.5,5.5]) for(const y of [-5.5,5.5]){
    const hole=new THREE.Path();
    hole.absarc(x,y,.55,0,2*Math.PI,true);
    cameraBoard.holes.push(hole);
  }
  const cameraPcb=new THREE.ExtrudeGeometry(cameraBoard,{depth:1.3,bevelEnabled:false});
  cameraPcb.rotateX(Math.PI/2);
  mesh(camera,cameraPcb,pcb,0,86.25,17.7);
  box(camera,black,0,87.45,17.7,10.6,2.4,10.6);
  function lens(material,y,r,length) {
    const geo=new THREE.CylinderGeometry(r,r,length,48);
    mesh(camera,geo,material,0,y,17.7);
  }
  lens(black,90.9,4.25,4.4);
  lens(black,93.0,4.7,1.25);
  lens(glass,93.69,3.35,.14);
  lens(black,93.77,2.05,.08);
  // The measured camera face is tipped 30 degrees above horizontal.
  camera.traverse(child=>{
    if(!child.isMesh) return;
    child.geometry.translate(0,-17.7,85.6);
    child.geometry.rotateX(Math.PI/6);
    child.geometry.translate(0,18.852,-84.869);
  });

  const board=part('Board on central mount');
  const boardShape=new THREE.Shape();
  boardShape.moveTo(-14.5,14.985);
  boardShape.lineTo(14.5,14.985);
  boardShape.lineTo(14.5,43.985);
  boardShape.lineTo(-14.5,43.985);
  boardShape.closePath();
  for(const x of [-12.75,12.75]) for(const y of [16.735,42.235]){
    const hole=new THREE.Path();
    hole.absarc(x,y,1.2,0,2*Math.PI,true);
    boardShape.holes.push(hole);
  }
  mesh(board,new THREE.ExtrudeGeometry(boardShape,{depth:1.6,bevelEnabled:false}),pcb,0,0,21);
  box(board,black,-3,28,23.45,8,8,1.7);
  box(board,silver,8.5,34.4,23.2,5.2,4,1.2);
  for(const x of [-12.75,12.75]) for(const y of [16.735,42.235]){
    ring(board,gold,x,y,22.6,1.65,36,.14,[[0,0,1.2,36]]);
  }
  for(let i=0;i<6;i++){
    box(board,gold,-8.3+i*2.5,39.5,22.73,1.05,2.25,.26);
    box(board,black,-8.3+i*2.5,19.4,23.05,1.45,2.6,.9);
  }

  function bolt(x,y,bottom,top,name,standoffIndex=null,mount=false) {
    const radius=mount ? .95 : 1.4, nutDepth=mount?1.6:2.25;
    const reach=mount?2:2.7;
    const screw=part(name+' screw');
    cylinder(screw,fastener,x,y,(top+bottom-reach)/2,radius,top-bottom+reach);
    ring(screw,fastener,x,y,top,mount?1.75:2.55,48,mount?1.55:2.25,[[0,0,mount ? .82 : 1.25,6]]);
    cylinder(screw,black,x,y,top+.25,mount ? .8 : 1.23,.12);
    const nut=part(name+' nut');
    ring(nut,fastener,x,y,bottom-nutDepth,mount?2:2.9,6,nutDepth,[[0,0,radius+.02,32]]);
    const axis={x,z:-y,bottom,top,standoffIndex,mount};
    screw.userData.fastener={axis,isBolt:true};
    nut.userData.fastener={axis,isBolt:false};
  }
  const standoffs=[
    [-17.511,5.875,-3],[-17.411,-43.615,-3],[17.41,-43.615,-3],[17.51,5.875,-3],
    [-15.293,54.065,6],[-15.293,87.895,6],[15.292,54.065,6],[15.293,87.895,6],
  ];
  const standoffIndices=[0,5,6,10,2,21,3,7];
  standoffs.forEach(([x,y,z],i)=>bolt(x,y,z,32,'Standoff '+(i+1),standoffIndices[i]));
  const plateJoints=[];
  for(const sign of [-1,1]) for(const [x,y] of [[20.51,16.15],[20.51,42.82],[15.875,19.96],[15.875,39.01]]) {
    plateJoints.push([sign*x,y]);
  }
  plateJoints.forEach(([x,y],i)=>bolt(x,y,-3,9,'Lower plate joint '+(i+1)));
  for(const x of [-18.5,18.5]) bolt(x,29.485,6,19,'Central mount '+(x<0?'left':'right'),null,true);
  return groups;
}
