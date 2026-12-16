<?php

declare(strict_types=1);

// The router PHP's built-in server runs for the planner (Planner::start()): the planner on the
// project in TURNOUT_PLANNER_ROOT, with the autoloader in TURNOUT_PLANNER_AUTOLOAD and the
// project's own (its classes are what the planner plans with).

use Turnout\Viewer\Answer;
use Turnout\Viewer\Planner\PlannerServer;
use Turnout\Viewer\Planner\Project;

require (string) getenv('TURNOUT_PLANNER_AUTOLOAD');
$root = (string) getenv('TURNOUT_PLANNER_ROOT');
if (is_file("$root/vendor/autoload.php")) {
    require_once "$root/vendor/autoload.php";
}

$project = Project::of($root);
if (is_string($project)) {
    $answer = Answer::json(500, ['error' => $project]);
    http_response_code($answer->status);
    header("Content-Type: $answer->contentType");
    echo $answer->body;

    return true;
}
new PlannerServer($project)->serve();

return true;
