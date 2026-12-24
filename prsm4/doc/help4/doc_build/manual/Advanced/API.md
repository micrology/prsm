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

Arbitrary variables may be attached to both factors and links.  These are called `attributes` and they can be created, viewed and their values edited in the [Data View](/doc/help4/doc_build/manual/TableView.md#managing-the-whole-table).  Attributes have a title (the name that is shown at the top of their column in the Data View) and an internal name of the form `attX`, where `X` is a number, e.g. `att1`.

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
- version: the PRSM application version that last opened the writable map or saved a copy, or `null` if unknown
- schemaVersion: the map data format version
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
  "version": "4.0.1",
  "schemaVersion": 2,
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

### Get details of all factors and links

**Description:**

Returns an object incuding lists of all the factors and all the links in the map.  Each factor and link includes its full description .

**Parameters:**

- `roomID`: The room identifier for the map

**Response:**

Returns JSON string of an object with properties: factors, a list of factors, and links, a list of links.  For an explanation of the data provided for each factor and link, see [Get the details of a factor](#get-the-details-of-a-factor) and [Get the details of a link](#get-the-details-about-a-link).

**Example output:**

```json
{"factors":[{"created":{"time":1797928792879,"user":"Nigel"},"modified":{"time":1797929233711,"user":"Nigel"},"label":"A","style":"group0","x":-3530.6750297023136,"y":-500.28801774751446,"id":"5296480a-c917-4113-8d69-c09771d8a84c"},{"created":{"time":1797928799224,"user":"Nigel"},"modified":{"time":1797928848853,"user":"Nigel"},"label":"B","style":"group1","x":-3273.7307366029277,"y":-597.8774367612236,"id":"92d7de9c-53d6-4411-836d-2f854eb244ad"},{"created":{"time":1797928805174,"user":"Nigel"},"modified":{"time":1797928864242,"user":"Nigel"},"label":"C","style":"group0","x":-3022.962989010739,"y":-691.7609284706144,"overrides":{"background-opacity":1,"background-color":"rgb(0, 0, 0)","text-opacity":1,"color":"rgb(255, 255, 255)"},"id":"00e80320-737e-4e18-92e8-e760d94ece0e"},{"created":{"time":1797928817152,"user":"Nigel"},"modified":{"time":1797929233711,"user":"Nigel"},"label":"D","style":"group0","x":-2838.901932896275,"y":-492.8761631388783,"id":"51e44bac-14ae-4250-b40c-639eee904cac"},{"created":{"time":1797928875155,"user":"Nigel"},"modified":{"time":1797929233711,"user":"Nigel"},"label":"E","style":"group0","x":-3164.7884812992943,"y":-359.31854580474646,"id":"6d2ee2ec-2ae1-4d5c-b3ef-792c59ea2295"}],"links":[{"created":{"time":1797928821063,"user":"Nigel"},"modified":{"time":1797928821063,"user":"Nigel"},"source":"5296480a-c917-4113-8d69-c09771d8a84c","target":"92d7de9c-53d6-4411-836d-2f854eb244ad","label":"","style":"edge0","id":"26a5a909-77fb-4be8-9086-d1660a4b2895"},{"created":{"time":1797928824502,"user":"Nigel"},"modified":{"time":1797928824502,"user":"Nigel"},"source":"92d7de9c-53d6-4411-836d-2f854eb244ad","target":"00e80320-737e-4e18-92e8-e760d94ece0e","label":"","style":"edge0","id":"a93f40ed-cf28-4021-b0a9-ae28ccc13a25"},{"created":{"time":1797928827238,"user":"Nigel"},"modified":{"time":1797928827238,"user":"Nigel"},"source":"00e80320-737e-4e18-92e8-e760d94ece0e","target":"51e44bac-14ae-4250-b40c-639eee904cac","label":"","style":"edge0","id":"6251a215-3943-48fa-965c-e6fe236193e8"},{"created":{"time":1797928834067,"user":"Nigel"},"modified":{"time":1797928834067,"user":"Nigel"},"source":"51e44bac-14ae-4250-b40c-639eee904cac","target":"5296480a-c917-4113-8d69-c09771d8a84c","label":"","style":"edge0","id":"f11ee3c2-5784-4217-9a7b-853703088672"}]}
```

### Get the details of a factor

`GET https://prsm.uk/prsm4/api/map{roomID}/factor/{factorID}`

**Description:**

Returns full details about a specific factor in the map.

**Parameters:**

- `roomID`: The room identifier for the map
- `factorID`: The unique identifier for the factor

**Response:**

Returns a JSON string of an object with the properties:

- created: an object with time (timestamp) and user name ('API' if the factor was created through the API)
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

### Get the details about a link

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
    "created": { "time": 1797850939854, "user": "Nigel" },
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
[
    "group0",
    {
      "kind": "node",
      "name": "My new style label",
      "css": {
        "shape": "round-rectangle",
        "text-valign": "center",
        "width": "label",
        "height": "label",
        "background-color": "rgb(255,0,0)",
        "border-color": "rgb(154, 219, 180)",
        "border-width": 0,
        "border-style": "solid",
        "color": "rgb(0, 0, 0)",
        "font-size": 14,
        "font-family": "Oxygen, sans-serif",
        "font-style": "normal",
        "font-weight": "normal",
        "padding": 20,
        "background-opacity": 1
      }
    }
  ]
```

## Example

To show how one might put these endpoints together, the following complete program changes the background of all the factors that are the standard green (in fact, the colour 'rgb(154, 219, 180)') to red ('rgb(255, 0, 0)').  It first obtains a list of all factors, then examines each one to test its background colour, and then if the colour is green, changes it to red.

**JavaScriptjavascript**

```javascript
const ROOM_ID = 'ABC-DEF-GHI-JKL'
const BASE_URL = 'https://prsm.uk/prsm4/api/map'
const OLD_COLOR = 'rgb(154, 219, 180)'
const NEW_COLOR = 'rgb(255, 0, 0)'
const MAP_URL = `${BASE_URL}/${encodeURIComponent(ROOM_ID)}`

let lastRequestTime = 0

// Make sequential requests at least 100 ms apart to respect the API rate limit.
async function request(path, options = {}) {
  const wait = Math.max(0, 100 - (Date.now() - lastRequestTime))
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
  lastRequestTime = Date.now()

  const response = await fetch(`${MAP_URL}${path}`, {
    ...options,
    signal: AbortSignal.timeout(30000),
  })
  const text = await response.text()

  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(`HTTP ${response.status}: invalid JSON response: ${text.slice(0, 200)}`)
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${data?.error ?? response.statusText}`)
  }
  return data
}

// Ignore differences in case and spacing when comparing colour strings.
function normalizeColor(color) {
  return color.replace(/\s+/g, '').toLowerCase()
}

// Overrides take precedence over the factor's style, then the base style.
function backgroundColor(factor, styles) {
  const color =
    factor.overrides?.['background-color'] ??
    styles.get(factor.style)?.css?.['background-color'] ??
    styles.get('nodeBase')?.css?.['background-color']

  if (typeof color !== 'string') {
    throw new Error(`Cannot determine the background colour of factor ${factor.id}`)
  }
  return color
}

async function main() {
  console.log(`Reading room ${ROOM_ID}...`)

  // This endpoint returns complete factor records, including styles and overrides.
  const map = await request('/allFactorsAndLinks')
  if (!Array.isArray(map.factors)) {
    throw new Error('The API response does not contain a factors array')
  }
  console.log(`Found ${map.factors.length} factors.`)

  // Fetch styles once, rather than making a separate request for every factor.
  const styleEntries = await request('/styles')
  if (!Array.isArray(styleEntries)) {
    throw new Error('The API response does not contain a styles array')
  }
  const styles = new Map(styleEntries)

  // Resolve every colour before making any changes.
  const matches = map.factors.filter((factor) => {
    if (!factor || typeof factor.id !== 'string') {
      throw new Error('A factor has no valid ID')
    }
    return normalizeColor(backgroundColor(factor, styles)) === normalizeColor(OLD_COLOR)
  })
  console.log(`Found ${matches.length} factors with background colour ${OLD_COLOR}.`)

  let updated = 0
  for (const factor of matches) {
    try {
      // An override changes this factor without changing its shared style.
      await request(`/factor/${encodeURIComponent(factor.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          update: { overrides: { 'background-color': NEW_COLOR } },
        }),
      })
      updated++
      console.log(`Updated "${factor.label ?? ''}" (${factor.id}).`)
    } catch (error) {
      console.error(`Could not confirm update of factor ${factor.id}: ${error.message}`)
      console.error(`${updated} updates were confirmed before the program stopped.`)
      console.error('The last update may have succeeded; check the map before retrying.')
      process.exitCode = 1
      return
    }
  }

  console.log(`Complete: ${updated} factors updated to ${NEW_COLOR}.`)
}

main().catch((error) => {
  console.error(`Error: ${error.message}`)
  process.exitCode = 1
})
```

**Pythonpython**

```python
"""Change matching factor background colours using the PRSM 4 API.

Run with Python 3; no additional packages are needed.
"""

import json
import sys
import time
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen

ROOM_ID = "ABC-DEF-GHI-JKL"
BASE_URL = "https://prsm.uk/prsm4/api/map"
OLD_COLOR = "rgb(154, 219, 180)"
NEW_COLOR = "rgb(255, 0, 0)"
MAP_URL = f"{BASE_URL}/{quote(ROOM_ID, safe='')}"

last_request_time = 0.0


def request(path, method="GET", body=None):
    """Make sequential requests at least 100 ms apart and parse the JSON response."""
    global last_request_time
    wait = max(0, 0.1 - (time.monotonic() - last_request_time))
    if wait:
        time.sleep(wait)
    last_request_time = time.monotonic()

    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    http_request = Request(f"{MAP_URL}{path}", data=data, headers=headers, method=method)
    try:
        response = urlopen(http_request, timeout=30)
    except HTTPError as error:
        response = error

    with response:
        status = response.status
        if not isinstance(status, int):
            raise RuntimeError(f"Expected an HTTP status code, got {status!r}")
        reason = response.reason
        text = response.read().decode("utf-8", errors="replace")
    try:
        result = json.loads(text)
    except json.JSONDecodeError as error:
        raise RuntimeError(f"HTTP {status}: invalid JSON response: {text[:200]}") from error
    if not 200 <= status < 300:
        message = result.get("error", reason) if isinstance(result, dict) else reason
        raise RuntimeError(f"HTTP {status}: {message}")
    return result


def normalize_color(color):
    """Ignore differences in case and spacing when comparing colour strings."""
    return "".join(color.split()).lower()


def background_color(factor, styles):
    """Resolve the override before the factor's shared style."""
    overrides = factor.get("overrides")
    if overrides is None:
        overrides = {}
    if not isinstance(overrides, dict):
        raise ValueError(f"Invalid overrides for factor {factor['id']}")
    color = overrides.get("background-color")
    if color is None:
        style = styles.get(factor.get("style"))
        if style is None:
            style = {}
        if not isinstance(style, dict) or not isinstance(style.get("css", {}), dict):
            raise ValueError(f"Invalid style for factor {factor['id']}")
        color = style.get("css", {}).get("background-color")
    if not isinstance(color, str):
        raise ValueError(f"Cannot determine the background colour of factor {factor['id']}")
    return color


def main():
    """Find matching factors and update their individual background overrides."""
    print(f"Reading room {ROOM_ID}...")

    # This endpoint returns complete factor records, including styles and overrides.
    map_data = request("/allFactorsAndLinks")
    if not isinstance(map_data, dict) or not isinstance(map_data.get("factors"), list):
        raise ValueError("The API response does not contain a factors array")
    factors = map_data["factors"]
    print(f"Found {len(factors)} factors.")

    # Fetch styles once, rather than making a separate request for every factor.
    style_entries = request("/styles")
    if not isinstance(style_entries, list):
        raise ValueError("The API response does not contain a styles array")
    styles = dict(style_entries)

    # Resolve every colour before making any changes.
    matches = []
    for factor in factors:
        if not isinstance(factor, dict) or not isinstance(factor.get("id"), str):
            raise ValueError("A factor has no valid ID")
        if normalize_color(background_color(factor, styles)) == normalize_color(OLD_COLOR):
            matches.append(factor)
    print(f"Found {len(matches)} factors with background colour {OLD_COLOR}.")

    updated = 0
    for factor in matches:
        try:
            # An override changes this factor without changing its shared style.
            request(
                f"/factor/{quote(factor['id'], safe='')}",
                method="PATCH",
                body={"update": {"overrides": {"background-color": NEW_COLOR}}},
            )
        except (OSError, ValueError, TypeError, RuntimeError) as error:
            print(f"Could not confirm update of factor {factor['id']}: {error}", file=sys.stderr)
            print(f"{updated} updates were confirmed before the program stopped.", file=sys.stderr)
            print("The last update may have succeeded; check the map before retrying.", file=sys.stderr)
            return 1
        updated += 1
        print(f"Updated \"{factor.get('label') or ''}\" ({factor['id']}).")

    print(f"Complete: {updated} factors updated to {NEW_COLOR}.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, TypeError, RuntimeError) as error:
        print(f"Error: {error}", file=sys.stderr)
        sys.exit(1)
```

**PHPphp**

```php
<?php

// Run with PHP 7.3 or later and the cURL extension.
const ROOM_ID = 'ABC-DEF-GHI-JKL';
const BASE_URL = 'https://prsm.uk/prsm4/api/map';
const OLD_COLOR = 'rgb(154, 219, 180)';
const NEW_COLOR = 'rgb(255, 0, 0)';

/**
 * Make sequential requests at least 100 ms apart and parse the JSON response.
 */
function request($mapUrl, $path, $method = 'GET', $body = null)
{
    static $lastRequestTime = 0;
    $wait = max(0, 100000000 - (hrtime(true) - $lastRequestTime));
    if ($wait > 0) {
        usleep((int) ceil($wait / 1000));
    }
    $lastRequestTime = hrtime(true);

    $handle = curl_init($mapUrl . $path);
    if ($handle === false) {
        throw new RuntimeException('Could not initialise cURL');
    }
    $options = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_TIMEOUT => 30,
    ];
    if ($body !== null) {
        $options[CURLOPT_HTTPHEADER] = ['Content-Type: application/json'];
        $options[CURLOPT_POSTFIELDS] = json_encode($body, JSON_THROW_ON_ERROR);
    }
    if (!curl_setopt_array($handle, $options)) {
        throw new RuntimeException('Could not configure cURL');
    }
    $response = curl_exec($handle);
    if ($response === false) {
        throw new RuntimeException('cURL error: ' . curl_error($handle));
    }
    $status = curl_getinfo($handle, CURLINFO_HTTP_CODE);

    try {
        $data = json_decode($response, false, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        throw new RuntimeException(
            "HTTP $status: invalid JSON response: " . substr($response, 0, 200),
            0,
            $error
        );
    }
    if ($status < 200 || $status >= 300) {
        $message = is_object($data) ? ($data->error ?? 'Unknown error') : 'Unknown error';
        throw new RuntimeException("HTTP $status: $message");
    }
    return $data;
}

/**
 * Ignore differences in case and spacing when comparing colour strings.
 */
function normalizeColor($color)
{
    return strtolower(preg_replace('/\s+/', '', $color));
}

/**
 * Resolve the factor's override before its shared style.
 */
function backgroundColor($factor, $styles)
{
    $color = $factor->overrides->{'background-color'}
        ?? $styles[$factor->style ?? '']->css->{'background-color'}
        ?? null;
    if (!is_string($color)) {
        throw new RuntimeException("Cannot determine the background colour of factor {$factor->id}");
    }
    return $color;
}

/**
 * Find matching factors and update their individual background overrides.
 */
function main($mapUrl)
{
    echo 'Reading room ' . ROOM_ID . "...\n";

    // This endpoint returns complete factor records, including styles and overrides.
    $map = request($mapUrl, '/allFactorsAndLinks');
    if (!is_object($map) || !isset($map->factors) || !is_array($map->factors)) {
        throw new RuntimeException('The API response does not contain a factors array');
    }
    echo 'Found ' . count($map->factors) . " factors.\n";

    // Fetch styles once, rather than making a separate request for every factor.
    $styleEntries = request($mapUrl, '/styles');
    if (!is_array($styleEntries)) {
        throw new RuntimeException('The API response does not contain a styles array');
    }
    $styles = [];
    foreach ($styleEntries as $entry) {
        if (!is_array($entry) || count($entry) !== 2 || !is_string($entry[0])) {
            throw new RuntimeException('The API response contains an invalid style entry');
        }
        $styles[$entry[0]] = $entry[1];
    }

    // Resolve every colour before making any changes.
    $matches = [];
    foreach ($map->factors as $factor) {
        if (!is_object($factor) || !isset($factor->id) || !is_string($factor->id)) {
            throw new RuntimeException('A factor has no valid ID');
        }
        if (normalizeColor(backgroundColor($factor, $styles)) === normalizeColor(OLD_COLOR)) {
            $matches[] = $factor;
        }
    }
    echo 'Found ' . count($matches) . ' factors with background colour ' . OLD_COLOR . ".\n";

    $updated = 0;
    foreach ($matches as $factor) {
        try {
            // An override changes this factor without changing its shared style.
            request($mapUrl, '/factor/' . rawurlencode($factor->id), 'PATCH', [
                'update' => ['overrides' => ['background-color' => NEW_COLOR]],
            ]);
        } catch (Throwable $error) {
            fwrite(STDERR, "Could not confirm update of factor {$factor->id}: {$error->getMessage()}\n");
            fwrite(STDERR, "$updated updates were confirmed before the program stopped.\n");
            fwrite(STDERR, "The last update may have succeeded; check the map before retrying.\n");
            return 1;
        }
        $updated++;
        $label = $factor->label ?? '';
        echo "Updated \"$label\" ({$factor->id}).\n";
    }

    echo "Complete: $updated factors updated to " . NEW_COLOR . ".\n";
    return 0;
}

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    try {
        exit(main(BASE_URL . '/' . rawurlencode(ROOM_ID)));
    } catch (Throwable $error) {
        fwrite(STDERR, "Error: {$error->getMessage()}\n");
        exit(1);
    }
}
```