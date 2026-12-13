<?php

declare(strict_types=1);

// The router PHP's built-in server runs for bin/turnout-viewer: the viewer on the folders and
// files it was started on (TURNOUT_VIEWER_PATHS), with the editor's address (TURNOUT_VIEWER_EDITOR).

use Turnout\Viewer\Folders;
use Turnout\Viewer\Server;

use function Safe\json_decode;

require (string) getenv('TURNOUT_VIEWER_AUTOLOAD');

$paths = json_decode((string) getenv('TURNOUT_VIEWER_PATHS'), true);
$editor = (string) getenv('TURNOUT_VIEWER_EDITOR');
new Server(
    new Folders(is_array($paths) ? array_values(array_filter($paths, is_string(...))) : []),
    $editor === '' ? null : $editor,
)->serve();

return true;
