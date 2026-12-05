pluginManagement {
    repositories {
        gradlePluginPortal()
{{NEOFORGE_PLUGIN_REPO_BLOCK}}
    }
}

plugins {
    id 'org.gradle.toolchains.foojay-resolver-convention' version '1.0.0'
}

rootProject.name = '{{MODID}}'
