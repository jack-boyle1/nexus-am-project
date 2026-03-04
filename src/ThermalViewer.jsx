import { useEffect, useRef, useState } from "react";
import * as THREE from "three"; //For 3D rendering
import Papa from "papaparse"; //For CSV parsing
import { createTemperatureScale, createDeltaScale, distance } from "./utils"; //for mapping temperature to colour + calculating distance between points
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";

export default function ThermalViewer() {
  const mountRef = useRef(); //mount object reference
  const [mode, setMode] = useState("T1"); //temp mode to be visualised. defaults to T1
  const [threshold, setThreshold] = useState(50); //temperature threshold for defect detection
  const [info, setInfo] = useState(null); //selected point info for the ui display

  //Model and camera data. useRef instead of useState to persist through renders and not trigger re-renders
  const sceneRef = useRef();
  const cameraRef = useRef();
  const rendererRef = useRef(); //sends geometry to the gpu
  const pointsRef = useRef();

  const dataRef = useRef([]); //csv data
  const selectedPoints = useRef([]); //selected points data for calculating distance
  const defectSpheresRef = useRef([]);
  const measurementLinesRef = useRef([]);
  const tooltipRef = useRef(); //tooltip info
  const hoverPointRef = useRef(); //yellow hover point info

  //clears spheres on re-renders either between modes or new csv file
  function clearDefects() {
    defectSpheresRef.current.forEach((s) => sceneRef.current.remove(s));
    defectSpheresRef.current = []; //current variable used for storing current state, so that changes can be verified later on
  }

  //clears measurement lines on re-renders either between modes or new csv file
function clearMeasurementLines() {
  measurementLinesRef.current.forEach((line) => {
    //remove from scene
    sceneRef.current.remove(line);

    //dispose geometry and material to free GPU memory
    if (line.geometry) line.geometry.dispose();
    if (line.material) line.material.dispose();
  });

  measurementLinesRef.current = [];
  selectedPoints.current = []; //also reset selected points
}

  function renderPoints(data) {
    const scene = sceneRef.current;

    //dispose of old data
    if (pointsRef.current) {
      pointsRef.current.geometry.dispose();
      pointsRef.current.material.dispose();
      scene.remove(pointsRef.current);
    }

    //same thing but with defects
    clearDefects();

    //create point data
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(data.length * 3);
    const colors = new Float32Array(data.length * 3);

    let min = Infinity;
    let max = -Infinity;

    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      const value = mode === "T1" ? d.T1 : mode === "T2" ? d.T2 : d.delta;
      if (value < min) min = value;
      if (value > max) max = value;
    }

    //choose colour scale based on mode
    const scale =
      mode === "delta"
        ? createDeltaScale(min, max)
        : createTemperatureScale(min, max);

    // loop for creating points
    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      positions[i * 3] = d.x;
      positions[i * 3 + 1] = d.y;
      positions[i * 3 + 2] = d.z;

      //temp values for selected mode
      const value = mode === "T1" ? d.T1 : mode === "T2" ? d.T2 : d.delta;

      let color;

      //for mode delta, if delta T exceeds the threshold colour the points red and add a defect sphere for clarity
      if (mode === "delta" && Math.abs(d.delta) > threshold) {
        color = new THREE.Color(1, 0, 0);
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(1),
          new THREE.MeshBasicMaterial({
            color: 0xff0000,
            opacity: 0.5,
            transparent: true,
          }),
        );
        sphere.position.set(d.x, d.y, d.z);
        scene.add(sphere);
        defectSpheresRef.current.push(sphere);
      } else {
        //otherwise just normal colour scale stuff
        color = new THREE.Color(scale(value));
      }

      //colour rgb for x,y,z axes respectively
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }

    //Uploads buffers to the GPU
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();

    // Creates material
    const material = new THREE.PointsMaterial({
      size: 1.2,
      vertexColors: true, //per-point colurs
      sizeAttenuation: true, //size of points scales with distance
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points); //adds the points to the scene
    pointsRef.current = points; //stores the current state of things
  }

  //Runs once on mount
  useEffect(() => {
    //Creates the scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf0f0f0);
    sceneRef.current = scene;

    //Creates the axes
    const axes = new THREE.AxesHelper(50);
    scene.add(axes);

    //Creates camera
    const camera = new THREE.PerspectiveCamera(
      75, //FOV
      window.innerWidth / window.innerHeight,
      0.1,
      10000,
    );
    camera.position.set(100, 100, 100);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true }); //Creates renderer with anti-alias for imporoved visual quality
    renderer.setSize(window.innerWidth, window.innerHeight); //fills screen
    mountRef.current.appendChild(renderer.domElement); //mounts renderer to DOM
    rendererRef.current = renderer;

    //creates camera controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; //for smooth motion

    //tooltip stuff
    const tooltip = document.createElement("div");
    tooltip.style.position = "absolute";
    tooltip.style.pointerEvents = "none";
    tooltip.style.background = "rgba(0,0,0,0.7)";
    tooltip.style.color = "white";
    tooltip.style.padding = "4px 8px";
    tooltip.style.borderRadius = "4px";
    tooltip.style.fontSize = "12px";
    tooltip.style.display = "none";
    document.body.appendChild(tooltip);
    tooltipRef.current = tooltip;

    //Allow point picking for distance calculation with a maximum of 2 points
    const raycaster = new THREE.Raycaster();
    raycaster.params.Points.threshold = 2;
    const mouse = new THREE.Vector2();

    //Visible sphere when hovering for UX
    const hoverSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.5),
      new THREE.MeshBasicMaterial({
        color: 0xffff00,
        opacity: 0.8,
        transparent: true,
      }),
    );
    hoverSphere.visible = false;
    scene.add(hoverSphere);
    hoverPointRef.current = hoverSphere;

    //Handles changes when mouse is moved
    function onMouseMove(event) {
      if (!pointsRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1; //converts mouse position into coordinates
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObject(pointsRef.current);

      // If mouse is over the model, show hover sphere and tooltip info
      if (intersects.length > 0) {
        const index = intersects[0].index;
        const point = dataRef.current[index];

        tooltip.style.display = "block";
        tooltip.style.left = event.clientX + 10 + "px";
        tooltip.style.top = event.clientY + 10 + "px";
        tooltip.innerHTML = `
      <strong>Coordinates:</strong> (${point.x.toFixed(2)}, ${point.y.toFixed(2)}, ${point.z.toFixed(2)})<br/>
      <strong>T1:</strong> ${point.T1}<br/>
      <strong>T2:</strong> ${point.T2}<br/>
      <strong>ΔT:</strong> ${point.delta.toFixed(2)}
    `;

        if (hoverPointRef.current) {
          hoverPointRef.current.position.set(point.x, point.y, point.z);
          hoverPointRef.current.visible = true;
        }
      } else {
        tooltip.style.display = "none";
        if (hoverPointRef.current) hoverPointRef.current.visible = false;
      }
    }

    renderer.domElement.addEventListener("mousemove", onMouseMove); //add event listener for mouse movement

    //Handles clicking logic
    function onClick(event) {
      if (!pointsRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObject(pointsRef.current);

      //Only store points info if it's on the model
      if (intersects.length > 0) {
        const index = intersects[0].index;
        const point = dataRef.current[index];

        selectedPoints.current.push(point); //store point info
        setInfo(point);

        if (selectedPoints.current.length === 2) {
          const p1 = new THREE.Vector3( //coordinates
            selectedPoints.current[0].x,
            selectedPoints.current[0].y,
            selectedPoints.current[0].z,
          );
          const p2 = new THREE.Vector3(
            selectedPoints.current[1].x,
            selectedPoints.current[1].y,
            selectedPoints.current[1].z,
          );

          //create line
          const geometryLine = new THREE.BufferGeometry().setFromPoints([
            p1,
            p2,
          ]);
          const materialLine = new THREE.LineBasicMaterial({ color: 0xff0000 });
          const line = new THREE.Line(geometryLine, materialLine);

          //add line
          scene.add(line);
          measurementLinesRef.current.push(line);

          //calculate distance
          const d = distance(
            selectedPoints.current[0],
            selectedPoints.current[1],
          );
          
          //alert for UX
          alert("Distance: " + d.toFixed(3));
          selectedPoints.current = [];
        }
      }
    }

    renderer.domElement.addEventListener("click", onClick); //add event listener for clicking

    //Handles zooming so that the dimensions of the page and not messed with
    function onResize() {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
    window.addEventListener("resize", onResize); //... for zooming

    //Animation logic that keeps updating every frame
    function animate() {
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    }
    animate();

    //parse csv data
    fetch("/thermal_T1_T2.csv")
      .then((res) => res.text())
      .then((csvText) => {
        Papa.parse(csvText, {
          header: false,
          dynamicTyping: true,
          skipEmptyLines: true,
          complete: function (results) {
            const data = results.data
              .map((row) => ({
                x: Number(row[1]),
                y: Number(row[2]),
                z: Number(row[3]),
                T1: Number(row[4]),
                T2: Number(row[5]),
                delta: Number(row[5]) - Number(row[4]),
              }))
              .filter((d) => d.x !== undefined && !isNaN(d.x));

            dataRef.current = data;
            renderPoints(data); //render data
          },
        });
      });

      //Return runs when the component unmounts and is run before the effect runs
    return () => {
      renderer.domElement.removeEventListener("click", onClick);
      renderer.domElement.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("resize", onResize);
      renderer.dispose()
      if (tooltipRef.current) document.body.removeChild(tooltipRef.current);
    };
  }, []); //end of useEffect #1

  //Separate functionality for loading user selected CSV alongside default upload from /public
  function loadCSV(file) {
    Papa.parse(file, {
      header: false,
      dynamicTyping: true,
      skipEmptyLines: true,
      complete: function (results) {
        const data = results.data
          .map((row) => ({
            x: Number(row[1]),
            y: Number(row[2]),
            z: Number(row[3]),
            T1: Number(row[4]),
            T2: Number(row[5]),
            delta: Number(row[5]) - Number(row[4]),
          }))
          .filter((d) => d.x !== undefined && !isNaN(d.x));

        dataRef.current = data;
        clearMeasurementLines();
        renderPoints(data);
      },
    });
  }

  //2nd useEffect for  re-rendering when the mode or threshold changes
  useEffect(() => {
    if (dataRef.current.length > 0) {
      clearMeasurementLines();
      renderPoints(dataRef.current);
    }
  }, [mode, threshold]);

  return (
    <>
    {/* UI Panel */}
      <div id="ui-panel">
        <h3>NexusAM 3D Heat Map</h3>
        <input
          type="file"
          accept=".csv"
          onChange={(e) => loadCSV(e.target.files[0])}
        />
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="T1">T1</option>
          <option value="T2">T2</option>
          <option value="delta">ΔT</option>
        </select>
        <label>Defect Threshold (ΔT)</label>
        <input
          type="number"
          value={threshold}
          onChange={(e) => setThreshold(Number(e.target.value))}
        />
        <button onClick={clearMeasurementLines}>
          Clear Measurement Lines
        </button>
        {info && (
          <div>
            <hr />
            <strong>Point Info:</strong>
            <div>X: {info.x}</div>
            <div>Y: {info.y}</div>
            <div>Z: {info.z}</div>
            <div>T1: {info.T1}</div>
            <div>T2: {info.T2}</div>
            <div>ΔT: {info.delta}</div>
          </div>
        )}
      </div>



      {/* mountRef data comes in here, slipped into the ref parameter to mount to the DOM */}
      <div ref={mountRef} />
    </>
  );
}
