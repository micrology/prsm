> For AI agents: the complete documentation index is available at /doc/help4/doc_build/llms.txt, the full documentation bundle is available at /doc/help4/doc_build/llms-full.txt.

# Interfacing with PRSM (API)

## Overview

PRSM provides an API (Application Programming Interface) for other programs so that they can read and modify maps. This is done by accessing specific web addresses (called 'endpoints') with parameters that state what operation is to be carried out.

## Base URL

All the endpoints are based on the following web address - see below for the actual endpoints.

```text
https://prsm.uk/prsm4/api/map
```

## Authentication

All API accesses have to be accompanied by the room ID of the map to be accessed or modified. This map _must already exist_, having previously been created in the PRSM web app.  See [Sharing](/doc/help4/doc_build/manual/GettingStarted.md#sharing) for how to find the ID of a map.

## Rate limiting

To prevent malicious use, if calls from an IP address arrive at a rate of more than 20 per second, the excess will be rejected with a message and HTTP status `503`.  It is recommended that API calls are separated by calls to a `sleep` function that pauses the calling program for about 100 milliseconds between API accesses.

## Returned values

All the API endpoints return a [JSON](https://www.json.org/json-en.html) formatted string.  This will either be the retrieved data, or an error message.  The format of the retrieved data varies according to the endpoint, but the error messages are in a standard format, `{"error":"description"}`, for example:

```bash
{"error":"Map not found"}
```

In addition, the response includes a status code:

| Status | Meaning |
| - | - |
| `200` | Success |
| `400` | Invalid request or properties |
| `403` | Map is read-only |
| `404` | Map, factor, link or style not found |
| `409` | Duplicate element ID or directed link |
| `429` | Rate limit exceeded (20 requests per second per IP) |
| `500` | Server error |
| `503` | WebSocket disconnected before a write was confirmed |
| `504` | WebSocket synchronization or write confirmation timed out |

After a timeout or disconnect, a write may already have reached the server.
Read the map before retrying. As with other collaborative edits, concurrent
changes can supersede an API update.

## A simple example

To get a list of the factors and links in a map with the room ID `ABC-DEF-GHI-JKL`, one would use the web address:

```text
https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL
```

Normally this web address would be accessed from code inside a program or from the command line.  The program can be written in any suitable language such as JavaScript, Python or PHP.  For example, this snippet returns data about the map as a JSON string in the `data` variable (click on the tabs for samples in each language):

**JavaScriptjavascript**

```javascript
const response = await fetch(`https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      }
    })
if (!response.ok) {
      const errorData = await response.json()
      throw new Error(`HTTP ${response.status}: ${errorData.error || 'Unknown error'}`)
    }
const data = await response.json()
```

**Pythonpython**

```python
import requests

url = "https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL"
headers = {
    "Content-Type": "application/json"
}

try:
    response = requests.get(url, headers=headers)
    
    if not response.ok:
        try:
            error_data = response.json()
            error_msg = error_data.get('error', 'Unknown error')
        except ValueError:
            error_msg = 'Unknown error'
        raise Exception(f"HTTP {response.status_code}: {error_msg}")

    data = response.json()
    print(data)

except requests.exceptions.RequestException as e:
    print(f"An error occurred: {e}")
```

**PHPphp**

```php
<?php
$url = "https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL";
// Initialize cURL session
$ch = curl_init($url);
// Set cURL options
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    'Content-Type: application/json',
]);
// Execute request
$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
// Handle errors
if ($response === false) {
    throw new Exception('cURL error: ' . curl_error($ch));
}
curl_close($ch);
// Decode JSON response
$data = json_decode($response, true);
if ($httpCode < 200 || $httpCode >= 300) {
    $errorMsg = isset($data['error']) ? $data['error'] : 'Unknown error';
    throw new Exception("HTTP {$httpCode}: {$errorMsg}");
}
// Use $data as needed
?>
```

**GNU BashCommand Line**

```bash
curl -H "Content-Type: application/json" -X GET https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL
```

## Styles and overrides

The visual appearance of a factor (or a link) is determined by its style, unless the style has been overridden by changes that are specific to that factor or link.  The styles are those shown in the Factor (or Link) tabs in the Settings panel and are numbered from 0 to 15 (with style 0 at the top left, counting across rows and then down). If you double click a factor or link and change its appearance in the Edit Factor/Link dialog, the change overrides the feature inherited from the style.  For example, if the factor has style 0, and style 0 factors have a green background colour, the factor will appear green, unless the green background is overridden by a change to that factor to make its background red.  The API allows styles to be modified and also individual factors' and links' appearances to be modified by applying overrides.

## Modifying Factors and Links

When you want to modify a factor or link (for example, changing the colour of a factor), you send the changes to the API using a PATCH request. The request body must contain an `update` object with the properties you want to change. These properties will overwrite the existing values.

For example, to change a specific factor's background colour to red and increase its border width to 4 pixels, you would send the following PATCH request to `/api/map/{roomID}/factor/{factorID}`:

**JavaScriptjavascript**

```javascript
const response = await fetch(`https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL/factor/d4a66b88-993f-420f-beda-f2e6ffa0fec3`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        update: {overrides:{background-color: red, border-width: 4}}
       }),
      })
if (!response.ok) {
      const errorData = await response.json()
      throw new Error(`HTTP ${response.status}: ${errorData.error || 'Unknown error'}`)
    }
const data = await response.json()
```

**Pythonpython**

```python
import requests

url = "https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL/factor/d4a66b88-993f-420f-beda-f2e6ffa0fec3"

# In Python, we just use a dictionary for the body
payload = {
    "update": {
        {"overrides":
            {"background-color": "red",
            "border-width": 4
            }
        }
    }
}

# The 'json=' parameter handles headers and stringification automatically
response = requests.patch(url, json=payload)

# Checking for a successful response (200-299)
if not response.ok:
    try:
        error_data = response.json()
        error_msg = error_data.get('error', 'Unknown error')
    except ValueError:
        # In case the response isn't valid JSON
        error_msg = 'Unknown error'
    
    raise Exception(f"HTTP {response.status_code}: {error_msg}")

# Parse the successful response
data = response.json()
```

**PHPphp**

```php
<?php
$url = "https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL/factor/d4a66b88-993f-420f-beda-f2e6ffa0fec3";

// Prepare the JSON body payload
$payload = json_encode([
    'update' => [
        'overrides' => [
            'background-color' => 'red',
            'border-width' => 4
        ]
    ]
]);
// Initialize cURL session
$ch = curl_init($url);
// Configure cURL options
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CUSTOMREQUEST => 'PATCH',
    CURLOPT_HTTPHEADER => [
        'Content-Type: application/json',
        'Content-Length: ' . strlen($payload)
    ],
    CURLOPT_POSTFIELDS => $payload,
]);
// Execute request
$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
// Handle transport-level errors
if ($response === false) {
    throw new Exception('cURL error: ' . curl_error($ch));
}
curl_close($ch);
// Decode JSON response
$data = json_decode($response, true);
// Handle HTTP-level errors (like `!response.ok`)
if ($httpCode < 200 || $httpCode >= 300) {
    $errorMsg = isset($data['error']) ? $data['error'] : 'Unknown error';
    throw new Exception("HTTP {$httpCode}: {$errorMsg}");
}
// Use $data as needed
?>
```

**GNU BashCommand Line**

```bash
curl -H "Content-Type: application/json" -X PATCH \
   -d '{"update": {"overrides":{"background-color":"red","border-width":4}}}' \
   https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL/factor/d4a66b88-993f-420f-beda-f2e6ffa0fec3
```

:::tip

If you want to create a new factor or link with a specific design programmatically, it is helpful first to create a factor or link with that design by hand on a map and then use the `GET factor` endpoint to retrieve its details.  You can then use this as a template to create new similar factors or links programmatically.

:::

## Attributes

Arbitrary variables may be attached to both factors and links.  These are called `attributes` and they can be created, viewed and their values edited in the [Data View](/doc/help4/doc_build/manual/DataView.md#managing-the-whole-table).  Attributes have a title (the name that is shown at the top of their column in the Data View) and an internal name of the form `attX`, where `X` is a number, e.g. `att1`.

If there are any attributes defined for a factor or a link, the internal name and the attribute value will be returned when getting the details using the `GET factor` or `GET link` endpoints.  For example, the JSON returned might include `"att1":"female"`.  The JSON returned by the `GET map information` endpoint will include a property, `attributeTitles`, whose value is an object associating each of the internal attribute names with their external titles, e.g. `"attributeTitles":{"att1":"Gender"}`.

## Endpoints

### Get map information

`GET https://prsm.uk/prsm4/api/map{roomID}`

**Description:**

Returns data about the map as a whole.

**Parameters:**

- `roomID`: The room identifier for the map

**Response:**

Returns a JSON string of an object with the properties:

- room: the roomID
- title: the title of the map, if any
- viewOnly:  `true` if the map cannot be altered by the user or through the API
- version: the version number of PRSM used to create the map
- background: the color of the map background
- nodes: an array of the factors in the map.  Each consists of an object with properties:
  - id: a unique identifier for the factor
  - label: the label of the factor (the text that is visible on the factor)
  - x, y : the position of the factor on the underlying canvas (this does not change even if the map is scrolled around the viewport)
- edges: an array of the links in the map.   Each consists of an object with properties:
  - id: a unique identifier for the link
  - label: the label of the link, if any
  - source: the id of the factor that the link points away from
  - target: the id of the factor that the link points to

**Example output:**

```json
{
  "room": "ABC-DEF-GHI-JKL",
  "title": "Blank map",
  "viewOnly": false,
  "version": 4,
  "background": "rgb(255, 255, 255)",
  "attributeTitles": {},
  "nodes": [
    {
      "id": "d4a66b88-993f-420f-beda-f2e6ffa0fec3",
      "label": "Factor A",
      "x": -3790.0316868592736,
      "y": -107.09203168685919
    },
    {
      "id": "80cff832-291c-45b7-aa63-6e54f93861a7",
      "label": "Factor B",
      "x": -3267.670083876981,
      "y": -35.53564771668212
    }
  ],
  "edges": [
    {
      "id": "73eed0b9-d940-4f42-afa0-7e14f8742533",
      "source": "d4a66b88-993f-420f-beda-f2e6ffa0fec3",
      "target": "80cff832-291c-45b7-aa63-6e54f93861a7",
      "label": ""
    }
  ]
}
```

### Update a map's title and background

`PATCH https://prsm.uk/prsm4/api/map/{roomID}`

**Description:**

Updates the title and/or background colour of the map.

**Parameters:**

- `roomID`: The room identifier for the map

**Request Body:**

The body must include an `update` object with the properties to update: the new map title, the new background colour, or both.

**Example request body:**

```json
{
  "update": {
    "title": "New title",
    "background": "rgb(255,0,0)",
  }
}
```

**Response:**

Returns a JSON string of an object with the new title and background properties.

### Get the details of a factor

`GET https://prsm.uk/prsm4/api/map{roomID}/factor/{factorID}`

**Description:**

Returns full details about a specific factor in the map.

**Parameters:**

- `roomID`: The room identifier for the map
- `factorID`: The unique identifier for the factor

**Response:**

Returns a JSON string of an object with the properties:

- created: an object with time (timestamp) and user name ('API' if the factor was crested through the API)
- modified: an object with time (timestamp) and user name
- id: a unique identifier for the factor
- label: the label of the factor (the text that is visible on the factor)
- style: the style ID, a name such as `group0` for style 0
- x, y: the position of the factor on the underlying canvas
- overrides: a set of the style properties, if any, that are overriden for this factor
- note: an object in \[[https://quilljs.com/docs/delta/\](Quill](https://quilljs.com/docs/delta/]\(Quill) Delta) format that describes the Note associated with this factor

The possible overrides are:

| Property | Meaning |
| - | - |
| `shape` | Shape, e.g. `ellipse`, `round-rectangle`, `rectangle` |
| `background-color` | Fill colour |
| `background-opacity` | Fill opacity, 0–1 |
| `border-color` | Border colour |
| `border-opacity` | Border opacity, 0–1 |
| `border-width` | Border width |
| `border-style` | `solid`, `dashed`, `dotted` or `double` |
| `color` | Label colour |
| `text-opacity` | Label opacity, 0–1 |
| `font-size` | Label font size |
| `font-family` | Label font family |
| `font-style` | Font style, e.g. `normal` or `italic` |
| `font-weight` | Font weight, e.g. `normal` or `bold` |
| `width` | Factor width, or `"label"` |
| `height` | Factor height, or `"label"` |
| `padding` | Padding around the factor |
| `value` | Factor size |
| `text-valign` | Vertical label position: `top`, `center` or `bottom` |
| `text-margin-y` | Vertical label offset |

**Example output:**

```json
{
    "created": { "time": 1797850925735, "user": "Nigel" },
    "modified": { "time": 1797855016695, "user": "Nigel" },
    "label": "Factor A",
    "style": "group0",
    "x": -3790.0316868592736,
    "y": -107.09203168685919,
    "note": {
      "ops": [
        { "insert": "This is a " },
        { "insert": "note", "attributes": { "italic": true } },
        { "insert": "\n" }
      ]
    },
    "overrides": {
      "background-opacity": 0.25,
      "background-color": "rgb(140, 0, 0)",
      "border-style": "dotted",
      "border-width": 1,
      "border-opacity": 1,
      "border-color": "rgb(219, 107, 37)",
      "font-size": 10,
      "text-opacity": 1,
      "color": "rgb(219, 107, 37)"
    },
    "value": 28,
    "id": "d4a66b88-993f-420f-beda-f2e6ffa0fec3"
  }
```

### Update the details of a factor

`PATCH https://prsm.uk/prsm4/api/map{roomID}/factor/{factorID}`

**Description:**

Updates properties of a specific factor.

**Parameters:**

- `roomID`: The room identifier for the map
- `factorID`: The unique identifier for the factor

**Request Body:**

The body must include an `update` object with the properties to update. Any property of the factor can be updated (label, color, position, etc. - see the table above for a list of the possible properties). Setting an override to null removes it.

**Example request body:**

```json
{
  "update": {
    "overrides": {
        "label": "Updated label",
        "background-color": "rgb(255,0,0)",
        "border-width": 2
        }
  }
}
```

**Response:**

Returns the updated factor object with all its properties (same format as GET /map/\{roomID}/factor/\{factorID}).

### Add a new factor

`POST https://prsm.uk/prsm4/api/map{roomID}/factor/{factorID}`

**Description:**

Creates a new factor with the specified properties.

**Parameters:**

- `roomID`: The room identifier for the map
- `factorID`: The unique identifier for the new factor (should be a UUID)

**Request Body:**

The body must include a `spec` object with the factor properties. The only required property is `label`. All other properties have defaults:

- label (required): the text to display on the factor
- x, y (default: 0, 0): position on the canvas
- note: (default: blank): object in \[[https://quilljs.com/docs/delta/\](Quill](https://quilljs.com/docs/delta/]\(Quill) Delta) format describing a note
- style (default: `group0`): style name
- overrides (default: ): additional properties (see table above for a list of these properties)

**Response:**

Returns the created factor object with all its properties.

**Example request body:**

```json
{
    "spec": {
      "label": "New Factor",
      "x": 100,
      "y": 100,
      "style": "group1",
      "overrides": { "background-color": "yellow" }
    }
  }
```

### Delete a factor

`DELETE https://prsm.uk/prsm4/api/map{roomID}/factor/{factorID}`

**Description:**

Deletes a specific factor and all links connected to it.

**Parameters:**

- `roomID`: The room identifier for the map
- `factorID`: The unique identifier for the factor

**Response:**

Returns a success message.

**Example output:**

```json
{"message": "Factor deleted"}
```

### Get details about a link

`GET https://prsm.uk/prsm4/api/map{roomID}/link/{linkID}`

**Description:**

Returns full details about a specific link in the map.

**Parameters:**

- `roomID`: The room identifier for the map
- `linkID`: The unique identifier for the link

**Response:**

Returns a JSON string of an object with the properties:

- created: an object with time (timestamp) and user name
- modified: an object with time (timestamp) and user name
- id: a unique identifier for the link
- label: the label of the link, if any
- style: the style ID, a name such as `edge0` for style 0
- source: the id of the factor that the link points away from
- target: the id of the factor that the link points to
- note: an object in \[[https://quilljs.com/docs/delta/\](Quill](https://quilljs.com/docs/delta/]\(Quill) Delta) format that describes the Note associated with this link
- overrides: a set of the style properties, if any, that are overriden for this link

The override properties that might be returned are:

| Property | Meaning |
| - | - |
| `curve-style` | Link type, e.g. `straight`, `unbundled-bezier`, `round-segments` or `round-taxi` |
| `line-color` | Line colour |
| `line-opacity` | Line opacity, 0–1 |
| `width` | Line width |
| `line-style` | `solid`, `dashed` or `dotted` |
| `line-dash-pattern` | Array of dash and gap lengths, e.g. `[8, 4]` |
| `source-arrow-shape` | Arrow shape at the start of the link |
| `target-arrow-shape` | Arrow shape at the end of the link |
| `mid-target-arrow-shape` | Arrow shape in the middle of the link |
| `source-arrow-color` | Arrow colour at the start |
| `target-arrow-color` | Arrow colour at the end |
| `mid-target-arrow-color` | Arrow colour in the middle |
| `color` | Label colour |
| `text-opacity` | Label opacity, 0–1 |
| `font-size` | Label font size |
| `text-background-color` | Label background colour |
| `text-background-opacity` | Label background opacity, 0–1 |
| `text-background-padding` | Padding around the label background |

**Example output:**

```json
{
    "created": { "time": 1797850939854, "user": "Nigel" },
    "modified": { "time": 1797860120835, "user": "Nigel" },
    "source": "d4a66b88-993f-420f-beda-f2e6ffa0fec3",
    "target": "80cff832-291c-45b7-aa63-6e54f93861a7",
    "label": "Link A to B",
    "style": "edge0",
    "overrides": {
      "curve-style": "straight",
      "width": 4,
      "line-style": "dashed",
      "line-opacity": 1,
      "line-color": "rgb(219, 107, 37)",
      "target-arrow-color": "rgb(219, 107, 37)",
      "source-arrow-color": "rgb(219, 107, 37)",
      "mid-target-arrow-color": "rgb(219, 107, 37)",
      "target-arrow-shape": "square"
    },
    "id": "73eed0b9-d940-4f42-afa0-7e14f8742533"
  }
```

### Update details about a link

`PATCH https://prsm.uk/prsm4/api/map{roomID}/link/{linkID}`

**Description:**

Updates properties of a specific link.

**Parameters:**

- `roomID`: The room identifier for the map
- `linkID`: The unique identifier for the link

**Request Body:**

The body must include an `update` object with the properties to update. Any property of the link from the table above can be updated.

**Response:**

Returns the updated link object with all its properties (same format as GET /map/\{roomID}/link/\{linkID}).

**Example request:**

```json
{
    "update": {
      "label": "Updated link",
      "overrides": { "width": 8, "target-arrow-color": "red" }
    }
  }
```

**Example output:**

```json
{
    "created": { "time": 1797850939854, "user": "debug" },
    "modified": { "time": 1797860713010, "user": "API" },
    "source": "d4a66b88-993f-420f-beda-f2e6ffa0fec3",
    "target": "80cff832-291c-45b7-aa63-6e54f93861a7",
    "label": "Updated link",
    "style": "edge0",
    "overrides": {
      "curve-style": "straight",
      "width": 8,
      "line-style": "dashed",
      "line-opacity": 1,
      "line-color": "rgb(219, 107, 37)",
      "target-arrow-color": "red",
      "source-arrow-color": "rgb(219, 107, 37)",
      "mid-target-arrow-color": "rgb(219, 107, 37)",
      "target-arrow-shape": "square"
    },
    "id": "73eed0b9-d940-4f42-afa0-7e14f8742533"
  }
```

### Add a new link

`POST https://prsm.uk/prsm4/api/map{roomID}/link/{linkID}`

**Description:**

Creates a new link with the specified properties.

**Parameters:**

- `roomID`: The room identifier for the map
- `linkID`: The unique identifier for the new link (should be a UUID)

**Request Body:**

The body must include a `spec` object with the link properties. Required properties are `source` and `target` (factor IDs).
All other properties may be overridden (see the atble above for possible overrides):

- source (required): the id of the source factor
- target (required): the id of the target factor
- label (optional): text to display on the link, default none
- style (default: `edge0`): style name
- overrides (default: `{}`):object with properties taken from the table above

**Response:**

Returns the created link object with all its properties. Returns an error if either the `source` or `target` factor does not exist.

**Example request:**

```json
{
    "spec": {
      "source": "80cff832-291c-45b7-aa63-6e54f93861a7",
      "target": "d4a66b88-993f-420f-beda-f2e6ffa0fec3",
      "label": "New link"
    }
  }
```

### Delete a link

`DELETE https://prsm.uk/prsm4/api/map{roomID}/link/{linkID}`

**Description:**

Deletes a specific link.

**Parameters:**

- `roomID`: The room identifier for the map
- `linkID`: The unique identifier for the link

**Response:**

Returns a success message.

**Example output:**

```json
{"message": "Link deleted"}
```

### Get a list of all styles

`GET https://prsm.uk/prsm4/api/map/{roomID}/styles`

**Description:**

Returns details about all the styles (factor styles and link styles), as shown in the Settings panel.

**Parameters:**

- `roomID`: The room identifier for the map

**Response:**

Returns a JSON string of an Array of Arrays.  Each sub-array has one element that is the style name (e.g. `group0`, `group1` ... `group14` for factor styles and `edge0` ... `edge15` for link styles) and a second element that is an object describing the style.  For the properties of these objects, see the descriptions of factor and link properties above.

For example, the following shows the properties of `group0` returned from the default styles as they appear when you start a new map.

```json
     "group0",
      {
        "kind": "node",
        "name": "My style label",
        "css": {
          "shape": "round-rectangle",
          "text-valign": "center",
          "width": "label",
          "height": "label",
          "background-color": "rgb(154, 219, 180)",
          "border-color": "rgb(154, 219, 180)",
          "border-width": 0,
          "border-style": "solid",
          "color": "rgb(0, 0, 0)",
          "font-size": 14,
          "font-family": "Oxygen, sans-serif",
          "font-style": "normal",
          "font-weight": "normal",
          "padding": 20
        }
      }
```

### Get details of a style

`GET https://prsm.uk/prsm4/api/map/{roomID}styles/{styleID}`

**Description:**

Returns details about a style.

**Parameters:**

- `roomID`: The room identifier for the map
- `styleID`: The identifier (e.g. `group0`) of the style

**Response:**

Returns a JSON string of an Array with one element that is the style name (e.g. `group0`, `group1` ... `group15` for factor styles and `edge0` ... `edge15` for link styles) and a second element that is an object describing the style.  For the properties of these objects, see the descriptions of factor and link properties above.

### Update a style

`PATCH https://prsm.uk/prsm4/api/map/{roomID}styles/{styleID}`

**Description:**

Updates details about a style.

**Parameters:**

- `roomID`: The room identifier for the map
- `styleID`: The identifier (e.g. `group0`) of the style

**Request Body:**

The body must include an `update` object with the properties to update. Any property from the style can be updated by including it in a `css` object.  For a list, see the tables under PATCH for factor and for links. For example, `{"update": {"name": "My new style label", "css": {"background-color": "red"}}}`

**Response:**

Returns a JSON string of an object describing the style.  For the properties of these objects, see the descriptions of factor and link properties above.

**Example:**

The following shows what is returned from the default styles for the factor style, `group0` after updating the background colour to red (`rgb(255,0,0)`).

```json
{"node":{"groupLabel":"Sample","borderWidth":0,"borderWidthSelected":4,
"color":{"background":"rgb(255,0,0)"},"fixed":false,
"font":{"face":"Oxygen","color":"rgb(0, 0, 0)","size":14},
"labelHighlightBold":true,"margin":20,"shape":"box",
"shapeProperties":{"borderDashes":false},
"scaling":{"min":10,"max":40,"label":{"enabled":false,"min":10,"max":40}},
"size":25,"heightConstraint":false,"widthConstraint":false}}
```

## Example

To show how one might put these endpoints together, the following complete program changes the background of all the factors that are the standard green (in fact, the colour 'rgb(154, 219, 180)') to red ('rgb(255, 0, 0)').  It first obtains a list of all factors, then examines each one to test its background colour, and then if the colour is green, changes it to red.

**JavaScriptjavascript**

```javascript
/**
 * Update factor colors in a PRSM map
 * Finds all factors with a specific background color and updates them to a new color
 */

const ROOM_ID = 'ABC-DEF-GHI-JKL'
const BASE_URL = 'https://prsm.uk/prsm4/api/map'
const OLD_COLOR = 'rgb(154, 219, 180)'
const NEW_COLOR = 'rgb(255, 0, 0)'

async function main() {
  try {
    console.log(`Fetching map data for room ${ROOM_ID}...`)

    // Get the map data to retrieve all factor IDs
    const mapResponse = await fetch(`${BASE_URL}/${ROOM_ID}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      }
    })

    if (!mapResponse.ok) {
      const errorData = await mapResponse.json()
      throw new Error(`HTTP ${mapResponse.status}: ${errorData.error || 'Unknown error'}`)
    }

    const mapData = await mapResponse.json()
    const factorIds = mapData.nodes.map(node => node.id).filter(id => id) // filter out any null/undefined ids

    console.log(`Found ${factorIds.length} factors in the map`)

    // Fetch details for each factor to check its background color
    const factorsToUpdate = []

    for (const factorId of factorIds) {
      console.log(`Checking factor ${factorId}...`)

      const factorResponse = await fetch(`${BASE_URL}/${ROOM_ID}/factor/${factorId}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        }
      })

      if (!factorResponse.ok) {
        console.warn(`Failed to fetch factor ${factorId}, skipping...`)
        continue
      }

      const factorData = await factorResponse.json()

      // Check if the background color matches the old color
      // Note: colors may have spaces after commas, so we normalize them
      const normalizeColor = (color) => color.replace(/\s+/g, '')

      if (factorData.color && factorData.color.background) {
        const currentColor = normalizeColor(factorData.color.background)
        const targetColor = normalizeColor(OLD_COLOR)

        if (currentColor === targetColor) {
          factorsToUpdate.push({
            id: factorId,
            label: factorData.label
          })
        }
      }
    }

    console.log(`\nFound ${factorsToUpdate.length} factors with background color ${OLD_COLOR}`)

    // Update each matching factor
    for (const factor of factorsToUpdate) {
      console.log(`Updating factor "${factor.label}" (${factor.id})...`)

      const updateResponse = await fetch(`${BASE_URL}/${ROOM_ID}/factor/${factor.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          update: {
            color: {
              background: NEW_COLOR
            }
          }
        })
      })

      if (!updateResponse.ok) {
        const errorData = await updateResponse.json()
        console.error(`Failed to update factor ${factor.id}: ${errorData.error}`)
        continue
      }

      const updatedFactor = await updateResponse.json()
      console.log(`✓ Updated "${updatedFactor.label}" to ${NEW_COLOR}`)
    }

    console.log(`\nComplete! Updated ${factorsToUpdate.length} factors.`)

  } catch (error) {
    console.error('Error:', error.message)
    process.exit(1)
  }
}

main()
```

**Pythonpython**

```python
import requests
import sys

# Constants
ROOM_ID = 'ABC-DEF-GHI-JKL'
BASE_URL = 'https://prsm.uk/prsm4/api/map'
OLD_COLOR = 'rgb(154, 219, 180)'
NEW_COLOR = 'rgb(255, 0, 0)'

def normalize_color(color_str):
    """Removes all whitespace to allow for accurate color comparison."""
    return color_str.replace(" ", "")

def main():
    headers = {'Content-Type': 'application/json'}
    
    try:
        print(f"Fetching map data for room {ROOM_ID}...")

        # 1. Get the map data
        map_response = requests.get(f"{BASE_URL}/{ROOM_ID}", headers=headers)
        
        if not map_response.ok:
            error_data = map_response.json()
            error_msg = error_data.get('error', 'Unknown error')
            raise Exception(f"HTTP {map_response.status_code}: {error_msg}")

        map_data = map_response.json()
        # Extract IDs using a list comprehension
        factor_ids = [node['id'] for node in map_data.get('nodes', []) if node.get('id')]

        print(f"Found {len(factor_ids)} factors in the map")

        # 2. Fetch details for each factor
        factors_to_update = []
        target_color_normalized = normalize_color(OLD_COLOR)

        for factor_id in factor_ids:
            print(f"Checking factor {factor_id}...")
            
            factor_response = requests.get(f"{BASE_URL}/{ROOM_ID}/factor/{factor_id}", headers=headers)

            if not factor_response.ok:
                print(f"Warning: Failed to fetch factor {factor_id}, skipping...")
                continue

            factor_data = factor_response.json()

            # Check nested dictionary for background color
            color_config = factor_data.get('color', {})
            current_bg = color_config.get('background')

            if current_bg:
                if normalize_color(current_bg) == target_color_normalized:
                    factors_to_update.append({
                        'id': factor_id,
                        'label': factor_data.get('label', 'Unknown')
                    })

        print(f"\nFound {len(factors_to_update)} factors with background color {OLD_COLOR}")

        # 3. Update each matching factor
        for factor in factors_to_update:
            print(f"Updating factor \"{factor['label']}\" ({factor['id']})...")

            payload = {
                "update": {
                    "color": {
                        "background": NEW_COLOR
                    }
                }
            }

            # Use the 'json' parameter to automatically set headers and stringify
            update_response = requests.patch(
                f"{BASE_URL}/{ROOM_ID}/factor/{factor['id']}", 
                json=payload
            )

            if not update_response.ok:
                error_data = update_response.json()
                print(f"Error: Failed to update factor {factor['id']}: {error_data.get('error')}")
                continue

            updated_data = update_response.json()
            print(f"✓ Updated \"{updated_data.get('label')}\" to {NEW_COLOR}")

        print(f"\nComplete! Updated {len(factors_to_update)} factors.")

    except Exception as e:
        print(f"Error: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()
```

**PHPphp**

```php
<?php
/**
 * Update factor colors in a PRSM map
 * Finds all factors with a specific background color and updates them to a new color
 */

const ROOM_ID = 'ABC-DEF-GHI-JKL';
const BASE_URL = 'https://prsm.uk/prsm4/api/map';
const OLD_COLOR = 'rgb(154, 219, 180)';
const NEW_COLOR = 'rgb(255, 0, 0)';

/**
 * Normalize color string by removing all whitespace
 */
function normalizeColor($color) {
    return preg_replace('/\s+/', '', $color);
}

/**
 * Make an HTTP request using cURL
 */
function makeRequest($url, $method = 'GET', $data = null) {
    $ch = curl_init();
    
    curl_setopt($ch, CURLOPT_URL, $url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
    
    if ($data !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
    }
    
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    
    if ($error) {
        throw new Exception("cURL error: $error");
    }
    
    $decoded = json_decode($response, true);
    
    if ($httpCode >= 400) {
        $errorMsg = isset($decoded['error']) ? $decoded['error'] : 'Unknown error';
        throw new Exception("HTTP $httpCode: $errorMsg");
    }
    
    return $decoded;
}

function main() {
    try {
        echo "Fetching map data for room " . ROOM_ID . "...\n";
        
        // Get the map data to retrieve all factor IDs
        $mapData = makeRequest(BASE_URL . '/' . ROOM_ID);
        
        $factorIds = array_filter(
            array_map(function($node) { return isset($node['id']) ? $node['id'] : null; }, $mapData['nodes']),
            function($id) { return !empty($id); }
        );
        
        echo "Found " . count($factorIds) . " factors in the map\n";
        
        // Fetch details for each factor to check its background color
        $factorsToUpdate = [];
        
        foreach ($factorIds as $factorId) {
            echo "Checking factor $factorId...\n";
            
            try {
                $factorData = makeRequest(BASE_URL . '/' . ROOM_ID . '/factor/' . $factorId);
                
                // Check if the background color matches the old color
                if (isset($factorData['color']['background'])) {
                    $currentColor = normalizeColor($factorData['color']['background']);
                    $targetColor = normalizeColor(OLD_COLOR);
                    
                    if ($currentColor === $targetColor) {
                        $factorsToUpdate[] = [
                            'id' => $factorId,
                            'label' => $factorData['label']
                        ];
                    }
                }
            } catch (Exception $e) {
                echo "Failed to fetch factor $factorId, skipping...\n";
                continue;
            }
        }
        
        echo "\nFound " . count($factorsToUpdate) . " factors with background color " . OLD_COLOR . "\n";
        
        // Update each matching factor
        foreach ($factorsToUpdate as $factor) {
            echo "Updating factor \"{$factor['label']}\" ({$factor['id']})...\n";
            
            try {
                $updatedFactor = makeRequest(
                    BASE_URL . '/' . ROOM_ID . '/factor/' . $factor['id'],
                    'PATCH',
                    [
                        'update' => [
                            'color' => [
                                'background' => NEW_COLOR
                            ]
                        ]
                    ]
                );
                
                echo "✓ Updated \"{$updatedFactor['label']}\" to " . NEW_COLOR . "\n";
            } catch (Exception $e) {
                echo "Failed to update factor {$factor['id']}: {$e->getMessage()}\n";
                continue;
            }
        }
        
        echo "\nComplete! Updated " . count($factorsToUpdate) . " factors.\n";
        
    } catch (Exception $e) {
        echo "Error: {$e->getMessage()}\n";
        exit(1);
    }
}

main();
```