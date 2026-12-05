package com.example.craftfx.command;

import com.example.craftfx.CraftFx;
import com.example.craftfx.entity.AuraEntity;
import com.mojang.brigadier.CommandDispatcher;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.server.level.ServerPlayer;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.neoforge.event.RegisterCommandsEvent;

public final class CraftFxCommands {
    private CraftFxCommands() {
    }

    @SubscribeEvent
    public static void onRegisterCommands(RegisterCommandsEvent event) {
        CommandDispatcher<CommandSourceStack> dispatcher = event.getDispatcher();
        dispatcher.register(Commands.literal("craftfx")
                .then(Commands.literal("aura").executes(context -> spawn(
                        context.getSource().getPlayerOrException(), AuraEntity.MODE_FOLLOW)))
                .then(Commands.literal("burst").executes(context -> spawn(
                        context.getSource().getPlayerOrException(), AuraEntity.MODE_BURST))));
    }

    private static int spawn(ServerPlayer player, byte mode) {
        AuraEntity aura = CraftFx.AURA.get().create(player.level());
        if (aura == null) {
            return 0;
        }
        aura.setPos(player.getX(), player.getY(), player.getZ());
        aura.setColor(0xFF66CCFF);
        aura.setRadius(2.5F);
        aura.setDensity(48);
        aura.setTotalLife(400);
        aura.setMode(mode);
        if (mode == AuraEntity.MODE_FOLLOW) {
            aura.setOwnerId(player.getId());
        }
        player.level().addFreshEntity(aura);
        return 1;
    }
}
