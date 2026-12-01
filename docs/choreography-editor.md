# Choreography editor

Open a choreography under **Choreografie**. Each card is a state with its own
ID and a reference to an exercise. The house identifies the initial state.
Incoming transitions can share the same side of a card, so the house keeps the
start visible on the card itself.

![Choreography graph with a house on the initial state and two routed transitions](assets/choreography-editor.png)

- Drag from a state's right handle to another state's left handle and enter a
  transition name. Connect a state to itself to create a repeat.
- Select a transition to edit its name. Drag its line where you want a bend, or
  drag an existing bend handle. Right-click a bend handle to remove that point.
- Select a transition and press **Delete** or **Backspace** to remove it. Select
  a state and press either key to open its removal confirmation. Removing a
  state also removes its incoming and outgoing transitions. Its exercise stays
  in the exercise list.
- To remove the initial state, select another state and choose **Nastaviť ako
  počiatočný** first.
- During a run, the graph controls the choreography. Clicking an outgoing arrow
  in the waiting state sends its transition signal.

The editor saves graph changes through `PUT /choreography/<id>`, including bend
coordinates. Documents without bend coordinates continue to use automatic
routing. See the [choreography file format](../services/exerciseConfigService/SCHEMAS.md#choreography)
and the [browser test commands](../web/README.md#check).
