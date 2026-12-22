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
